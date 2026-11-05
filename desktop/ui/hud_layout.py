"""Functional HUD layout inspired by the user's cinematic desktop reference."""
from PySide6.QtCore import Qt, QTimer, QDateTime, QLocale
from PySide6.QtGui import QPixmap
from PySide6.QtWidgets import (QApplication, QLabel, QPushButton, QVBoxLayout, QHBoxLayout,
    QLineEdit, QPlainTextEdit, QCheckBox, QSlider, QSpinBox, QScrollArea, QWidget, QLayout, QGridLayout)
from core.config_manager import ConfigManager
from core.resource_manager import ResourceManager
from rei import __version__
from rei.computer_access import set_full_access
from ui.hud_components import TOKENS, HudBackdrop, HudCard, HudReactor, SystemTelemetry, quick_action

T = TOKENS
STYLE = f'''
QMainWindow {{background:{T['bg']};}}
QWidget#CommandCenter {{font-family:'{T['font']}';font-size:{T['size_body']}px;}}
QLabel {{color:{T['text_body']};background:transparent;}}
QLabel#HudHeading {{color:#86e3f5;font-size:{T['size_caption']}px;font-weight:600;letter-spacing:1.5px;}}
QLabel#Muted {{color:{T['text_muted']};font-size:{T['size_caption']}px;}}
QLabel#Subtle {{color:{T['text_dim']};font-size:{T['size_caption']}px;}}
QLabel#MetricValue {{color:#7eeaff;font-size:{T['size_caption']}px;font-weight:600;}}
QLabel#Clock {{color:#d2f5ff;font-family:'{T['font_display']}','{T['font']}';font-size:{T['size_display']}px;font-weight:600;}}
QLabel#Brand {{color:#d8f8ff;font-family:'{T['font_display']}','{T['font']}';font-size:30px;font-weight:700;letter-spacing:3px;padding-left:3px;}}
QLabel#Badge {{color:{T['ok']};font-size:{T['size_caption']}px;padding:4px 10px;border:1px solid rgba(98,224,200,90);border-radius:11px;background:rgba(6,40,44,150);}}
QPushButton {{color:#b4eaf8;background:rgba(5,37,54,200);border:1px solid {T['line']};border-radius:{T['radius']}px;padding:7px 12px;min-height:18px;}}
QPushButton:hover {{background:#10475c;border-color:#69d9f2;color:white;}}
QPushButton:pressed {{background:#0a3446;}}
QPushButton:checked {{background:#12546b;border-color:#78eaff;color:white;}}
QPushButton:focus {{border-color:{T['line_strong']};}}
QPushButton#Primary {{background:#0e6683;border-color:#5fdcf5;color:#f2fdff;font-weight:600;}}
QPushButton#Primary:hover {{background:#1580a2;}}
QPushButton#Danger {{background:{T['danger_bg']};border-color:{T['danger_line']};color:{T['danger_text']};}}
QPushButton#Danger:hover {{background:rgba(104,36,64,230);border-color:#e08aa9;}}
QPushButton:disabled {{color:#577c8a;border-color:#1a3d4b;}}
QToolButton#HudQuickAction {{color:#a4def0;background:transparent;border:0;border-top:1px solid #1d5267;padding:8px 16px;font-size:{T['size_caption']}px;}}
QToolButton#HudQuickAction:hover {{background:rgba(32,115,144,80);color:white;border-top:1px solid #8aeaff;}}
QLineEdit,QPlainTextEdit,QSpinBox {{background:{T['surface_alt']};color:{T['text']};border:1px solid {T['line']};border-radius:{T['radius']}px;padding:7px 8px;selection-background-color:#17617b;font-size:{T['size_body']}px;}}
QLineEdit:focus,QPlainTextEdit:focus,QSpinBox:focus {{border-color:{T['line_strong']};}}
QSpinBox::up-button,QSpinBox::down-button {{width:16px;border:0;background:transparent;}}
QCheckBox {{color:#cdebf3;spacing:8px;font-size:{T['size_caption']}px;}}
QCheckBox::indicator {{width:14px;height:14px;border:1px solid #3b8199;border-radius:3px;background:rgba(2,18,30,220);}}
QCheckBox::indicator:hover {{border-color:#8aeaff;}}
QCheckBox::indicator:checked {{background:{T['accent']};border-color:#a8f1ff;}}
QSlider::groove:horizontal {{height:4px;background:#1c4250;border-radius:2px;}}
QSlider::sub-page:horizontal {{background:{T['accent_soft']};border-radius:2px;}}
QSlider::handle:horizontal {{width:12px;background:#7ce4f7;margin:-5px 0;border-radius:6px;}}
QProgressBar {{background:#17313e;border:0;border-radius:2px;}} QProgressBar::chunk {{background:qlineargradient(x1:0,y1:0,x2:1,y2:0,stop:0 #2aa3c7,stop:1 #6fe6ff);border-radius:2px;}}
QScrollArea {{background:transparent;border:0;}}
QScrollBar:vertical {{width:6px;background:transparent;margin:2px 0;}}
QScrollBar::handle:vertical {{background:#2b6378;min-height:28px;border-radius:3px;}}
QScrollBar::handle:vertical:hover {{background:#4aa8c4;}}
QScrollBar::add-line:vertical,QScrollBar::sub-line:vertical {{height:0;}}
QScrollBar::add-page:vertical,QScrollBar::sub-page:vertical {{background:transparent;}}
QToolTip {{color:{T['text']};background:#06202e;border:1px solid {T['line_strong']};padding:4px;}}
'''



def muted(value, name='Muted'):
    label=QLabel(value);label.setObjectName(name);label.setWordWrap(True)
    return label


def build_hud(window):
    w=window
    w.setWindowTitle('REI • Kişisel Asistan')
    w.setStyleSheet(STYLE)
    # Keep the command center usable on 1280x720 displays; the side panels
    # remain scrollable when the available height is smaller than the ideal layout.
    w.setMinimumSize(900,600)
    available=QApplication.primaryScreen().availableGeometry()
    w.resize(min(1400,max(1040,available.width()-60)),min(890,max(620,available.height()-70)))
    root=HudBackdrop();w.setCentralWidget(root)
    layout=QVBoxLayout(root);layout.setContentsMargins(TOKENS['space_xl'],TOKENS['space_lg'],TOKENS['space_xl'],TOKENS['space_lg']);layout.setSpacing(TOKENS['space_md'])

    header=QHBoxLayout()
    status=muted('KİŞİSEL WINDOWS ASİSTANI\nYEREL KONTROL MERKEZİ')
    status.setAccessibleName('REI uygulama açıklaması')
    status.setMinimumWidth(180);header.addWidget(status)
    brand=QLabel('REI');brand.setObjectName('Brand');brand.setAlignment(Qt.AlignCenter)
    brand.setAccessibleName('REI')
    header.addWidget(brand,1)
    w.badge=QLabel('●  Komut bekleniyor');w.badge.setObjectName('Badge')
    w.badge.setAccessibleName('Görev durumu')
    header.addWidget(w.badge)
    w.game_button=QPushButton('Oyun modu');w.game_button.setCheckable(True)
    w.game_button.setAccessibleName('Oyun modu')
    w.game_button.toggled.connect(w.toggle_game_mode);header.addWidget(w.game_button)
    layout.addLayout(header)

    columns=QHBoxLayout();columns.setSpacing(TOKENS['space_lg']);layout.addLayout(columns,1)
    left=QVBoxLayout();left.setContentsMargins(0,0,0,0);left.setSpacing(TOKENS['space_md'])
    w.telemetry=SystemTelemetry();left.addWidget(w.telemetry)
    model=HudCard('MODEL VE SES')
    w.model_label=QLabel();w.model_label.setWordWrap(True);model.content.addWidget(w.model_label)
    model.content.addWidget(muted('Bağlantını Ayarlar üzerinden yapılandır.','Subtle'))
    model_button=QPushButton('Model / ses ayarları');model_button.clicked.connect(w.open_settings)
    model.content.addWidget(model_button);left.addWidget(model)
    access=HudCard('BİLGİSAYAR ERİŞİMİ')
    w.full_access=QCheckBox('Tam bilgisayar erişimi')
    w.full_access.setToolTip('Bu oturumda Windows hesabının dosya ve uygulama araçlarını açar. Silme ve gönderme gibi işlemler ayrıca onaylanır.')
    w.full_access.toggled.connect(set_full_access);access.content.addWidget(w.full_access)
    access.content.addWidget(muted('Windows hesabının izinleri geçerlidir. Silme ve gönderme ayrıca onaylanır.','Subtle'))
    left.addWidget(access)
    cowork=HudCard('COWORK • GEMİNİ')
    w.cowork_mode=QCheckBox('Cowork modu (görevi adım adım yap)')
    w.cowork_mode.setToolTip('Komutlar Gemini ile adım adım yürütülür. Bilgisayar erişimi kapalıysa hiçbir araç çalışmaz; silme, gönderme ve yazma onay ister.')
    cowork.content.addWidget(w.cowork_mode)
    w.cowork_apps=muted('','Subtle');w.cowork_apps.setWordWrap(True);cowork.content.addWidget(w.cowork_apps)
    from ui.cowork_panel import add_app,remove_app,refresh_apps_label
    add_button=QPushButton('Uygulama ekle…');add_button.clicked.connect(lambda:add_app(w));cowork.content.addWidget(add_button)
    remove_button=QPushButton('Uygulama kaldır');remove_button.clicked.connect(lambda:remove_app(w));cowork.content.addWidget(remove_button)
    refresh_apps_label(w);left.addWidget(cowork)
    left.addStretch()
    left_column=QWidget();left_column.setMinimumWidth(214);left_column.setMaximumWidth(290);left_column.setLayout(left)
    left_scroll=QScrollArea();left_scroll.setWidgetResizable(True);left_scroll.setWidget(left_column)
    left_scroll.setMinimumWidth(222);left_scroll.setMaximumWidth(300);left_scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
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
    w.transcript.setAccessibleName('REI komut günlüğü')
    w.transcript.setMinimumHeight(64);w.transcript.setMaximumHeight(145)
    w.transcript.setPlaceholderText('REI ile Türkçe çalış.\n\nYerel komut: kamerayı aç\nYerel komut: not defterini aç\nGelişmiş görevler için modelini Ayarlar’dan bağla.')
    console.content.addWidget(w.transcript,1)
    w.progress=muted('Yerel komutlar hazır · Model bağlantısını Ayarlar’dan yapılandır.')
    w.progress.setAccessibleName('Görev ilerleme durumu')
    console.content.addWidget(w.progress)
    w.read_responses = QCheckBox('Yanıtları sesli oku')
    w.read_responses.setChecked(ConfigManager.get('tts_read_responses', True) is True)
    w.read_responses.toggled.connect(lambda checked: ConfigManager.set_value('tts_read_responses', checked))
    console.content.addWidget(w.read_responses)
    row=QHBoxLayout();row.setSpacing(7)
    w.command=QLineEdit();w.command.setPlaceholderText('REI, komutunu yaz…');w.command.returnPressed.connect(w.send)
    w.command.setAccessibleName('REI komut alanı')
    row.addWidget(w.command,1)
    w.send_button=QPushButton('Gönder');w.send_button.setObjectName('Primary');w.send_button.clicked.connect(w.send)
    w.send_button.setAccessibleName('Komutu gönder')
    row.addWidget(w.send_button)
    cancel=QPushButton('Durdur');cancel.setObjectName('Danger');cancel.setAccessibleName('Çalışan görevi durdur');cancel.clicked.connect(w.cancel_current);row.addWidget(cancel)
    console.content.addLayout(row);middle.addWidget(console)
    middle_widget=QWidget();middle_widget.setLayout(middle);columns.addWidget(middle_widget,1)

    right=QWidget();right_layout=QVBoxLayout(right);right_layout.setContentsMargins(0,0,8,0)
    right_layout.setSpacing(TOKENS['space_md']);right_layout.setSizeConstraint(QLayout.SetMinimumSize)
    camera=HudCard('KAMERA / EL TAKİBİ');camera.content.setSpacing(8)
    w.preview=QLabel('KAMERA KAPALI\n\nGörüntü bekleniyor')
    w.preview.setAlignment(Qt.AlignCenter);w.preview.setMinimumSize(252,146)
    w.preview.setStyleSheet(f"background:rgba(0,17,29,170);border:1px solid {TOKENS['line']};border-radius:{TOKENS['radius']}px;color:{TOKENS['text_dim']};font-size:11px;")
    camera.content.addWidget(w.preview)
    camera_row=QHBoxLayout();camera_row.addWidget(QLabel('Kamera'))
    w.camera_index=QSpinBox();w.camera_index.setRange(0,5);w.camera_index.setFixedWidth(58)
    camera_row.addWidget(w.camera_index)
    w.camera_button=QPushButton('Kamerayı aç');w.camera_button.clicked.connect(w.toggle_camera)
    camera_row.addWidget(w.camera_button);camera.content.addLayout(camera_row)
    w.gesture_enabled=QCheckBox('El hareketleriyle fareyi kontrol et')
    w.gesture_enabled.toggled.connect(w.set_gesture_control);camera.content.addWidget(w.gesture_enabled)
    smoothing_row=QHBoxLayout();smoothing_row.addWidget(muted('İmleç tepkisi'))
    smoothing_value=QLabel('30');smoothing_value.setObjectName('MetricValue');smoothing_row.addWidget(smoothing_value)
    camera.content.addLayout(smoothing_row)
    w.smoothing=QSlider(Qt.Horizontal);w.smoothing.setRange(10,65);w.smoothing.setValue(30)
    w.smoothing.valueChanged.connect(w.set_smoothing)
    w.smoothing.valueChanged.connect(lambda value:smoothing_value.setText(str(value)))
    camera.content.addWidget(w.smoothing)
    camera.content.addWidget(muted('JESTLER','HudHeading'))
    gestures=QGridLayout();gestures.setHorizontalSpacing(TOKENS['space_md']);gestures.setVerticalSpacing(6);gestures.setColumnStretch(1,1)
    w.gesture_toggles={}
    for key,label in (('double_v','Çift Tık V'),('double_pinch','Çift Tık Orta Çimdik'),('right_click','Sağ Tık'),
                      ('window','Pencere Taşıma'),('scroll','Scroll'),('combo','İki El Komboları')):
        box=w.gesture_toggles[key]=QCheckBox(label);box.setChecked(ConfigManager.get(f'hand_{key}', True) is True)
        box.setToolTip(label)
        box.toggled.connect(lambda checked,key=key:(ConfigManager.set_value(f'hand_{key}', checked),w.apply_gesture_toggles()))
        index=len(w.gesture_toggles)-1;gestures.addWidget(box,index//2,index%2)
    camera.content.addLayout(gestures)
    w.camera_status=muted('Kamera isteğinle açılır. F8: acil durdur.','Subtle');camera.content.addWidget(w.camera_status)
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
    camera.content.addWidget(muted('Kalibrasyonda sağ işaret parmağını rahatça eriştiğin dört köşeye götür. Fare kontrolü kapanır.','Subtle'))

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
    companion_row.setSpacing(TOKENS['space_md'])
    companion_row.addWidget(muted('Senin karakterin. Bekler, düşünür, konuşur ve yürür.'),1)
    companion.content.addLayout(companion_row)
    frequency=QSpinBox();frequency.setRange(0,5);frequency.setFixedWidth(58)
    frequency.setToolTip('0 = kendiliğinden hareket kapalı, 1 = sakin, 3 = normal, 5 = sık')
    frequency.setValue(int(ConfigManager.get('mascot_activity_level',3)))
    def activity_changed(value):
        ConfigManager.set_value('mascot_activity_level',value)
        if w.character:
            w.character.start_behavior_timer()
    frequency.valueChanged.connect(activity_changed)
    frequency_row=QHBoxLayout();frequency_row.addWidget(muted('Hareket sıklığı (0 kapalı, 5 sık)'),1)
    frequency_row.addWidget(frequency);companion.content.addLayout(frequency_row)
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
    w.camera_scroll.setMinimumWidth(276);w.camera_scroll.setMaximumWidth(344)
    w.camera_scroll.viewport().setStyleSheet('background:transparent');w.camera_scroll.setWidget(right)
    columns.addWidget(w.camera_scroll)

    footer=QHBoxLayout();footer.setSpacing(TOKENS['space_xs']);footer.addStretch()
    for label,kind,callback in (('Komutlar','commands',lambda:w.command.setFocus()),
                                ('Ses ayarları','voice',w.open_settings),('Dosyalar','files',w.open_files),
                                ('Görevler','tasks',w.open_tasks),('Geçmiş','tasks',w.open_history),('Ayarlar','settings',w.open_settings),
                                ('Maskot görünümü','robot',w.show_robot)):
        footer.addWidget(quick_action(label,kind,callback))
    footer.addStretch();layout.addLayout(footer)
    bottom=QHBoxLayout();bottom.addWidget(muted(f'REI {__version__}','Subtle'))
    bottom.addStretch();bottom.addWidget(muted('F8 · ACİL DURDUR','Subtle'))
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
