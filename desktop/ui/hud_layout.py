"""Command center layout in a Grok-style monochrome language: black canvas, centred chat, pill composer."""
from PySide6.QtCore import Qt, QTimer, QDateTime, QLocale
from PySide6.QtGui import QPixmap
from PySide6.QtWidgets import (QApplication, QLabel, QPushButton, QVBoxLayout, QHBoxLayout, QFrame, QSizePolicy,
    QLineEdit, QPlainTextEdit, QCheckBox, QSlider, QSpinBox, QScrollArea, QWidget, QLayout, QGridLayout)
from core.config_manager import ConfigManager
from core.resource_manager import ResourceManager
from rei import __version__
from rei.computer_access import set_full_access
from ui.hud_components import TOKENS, HudBackdrop, HudCard, HudReactor, SystemTelemetry, quick_action

T = TOKENS
STYLE = f'''
QMainWindow {{background:{T['bg']};}}
QWidget#CommandCenter {{font-family:'{T['font']}','{T['font_fallback']}','Segoe UI Variable',sans-serif;font-size:{T['size_body']}px;}}
QLabel {{color:{T['text_body']};background:transparent;}}
QLabel#HudHeading {{color:{T['text']};font-size:{T['size_body']}px;font-weight:600;}}
QLabel#SectionLabel {{color:{T['text_dim']};font-size:{T['size_caption']}px;font-weight:600;letter-spacing:.5px;}}
QLabel#Muted {{color:{T['text_muted']};font-size:12px;}}
QLabel#Subtle {{color:{T['text_dim']};font-size:{T['size_caption']}px;}}
QLabel#MetricValue {{color:{T['text']};font-size:12px;font-weight:600;}}
QLabel#Clock {{color:{T['text']};font-size:{T['size_display']}px;font-weight:500;}}
QLabel#Brand {{color:{T['text']};font-size:18px;font-weight:700;letter-spacing:-.3px;}}
QLabel#Badge {{color:{T['text_muted']};font-size:12px;padding:5px 12px;border:1px solid {T['line']};border-radius:14px;background:{T['surface']};}}
QLabel#StatusPill {{color:{T['text']};font-size:12px;padding:8px 12px;border:1px solid {T['line']};border-radius:{T['radius']}px;background:{T['surface_alt']};}}
QLabel#GestureGuide {{color:{T['text_body']};font-size:12px;padding:10px 12px;border:1px solid {T['line_subtle']};border-radius:{T['radius']}px;background:{T['bg']};}}
QPushButton {{color:{T['text']};background:{T['surface_alt']};border:1px solid {T['line']};border-radius:{T['radius']}px;padding:8px 14px;min-height:18px;}}
QPushButton:hover {{background:#1c1c1e;border-color:{T['line_strong']};}}
QPushButton:pressed {{background:#232326;}}
QPushButton:checked {{background:{T['accent_subtle']};border-color:{T['line_strong']};}}
QPushButton:focus {{border-color:{T['line_strong']};}}
QPushButton#Primary {{background:{T['accent']};border:0;color:#000000;font-weight:600;border-radius:14px;padding:6px 18px;min-height:20px;}}
QPushButton#Primary:hover {{background:{T['accent_soft']};}}
QPushButton#Primary:disabled {{background:#27272a;color:#71717a;}}
QPushButton#Ghost {{background:transparent;border:0;color:{T['text_muted']};border-radius:14px;padding:6px 12px;min-height:20px;}}
QPushButton#Ghost:hover {{background:{T['accent_subtle']};color:{T['text']};}}
QPushButton#Danger {{background:{T['danger_bg']};border-color:{T['danger_line']};color:{T['danger_text']};}}
QPushButton#Danger:hover {{background:rgba(239,68,68,48);}}
QPushButton:disabled {{color:#52525b;border-color:{T['line_subtle']};}}
QToolButton#SideNavItem {{color:{T['text_muted']};background:transparent;border:0;border-radius:10px;padding:8px 10px;font-size:13px;text-align:left;}}
QToolButton#SideNavItem:hover {{background:{T['surface_alt']};color:{T['text']};}}
QFrame#Composer {{background:{T['input_bg']};border:1px solid rgba(255,255,255,31);border-radius:{T['radius_pill']}px;}}
QLineEdit#ComposerInput {{background:transparent;border:0;padding:8px 6px;font-size:14px;color:{T['text']};}}
QPlainTextEdit#Transcript {{background:transparent;border:0;padding:4px;font-size:14px;color:{T['text']};}}
QLineEdit,QPlainTextEdit,QSpinBox {{background:{T['input_bg']};color:{T['text']};border:1px solid {T['line']};border-radius:10px;padding:7px 9px;selection-background-color:rgba(255,255,255,64);font-size:{T['size_body']}px;}}
QLineEdit:focus,QPlainTextEdit:focus,QSpinBox:focus {{border-color:{T['line_strong']};}}
QSpinBox::up-button,QSpinBox::down-button {{width:16px;border:0;background:transparent;}}
QCheckBox {{color:{T['text_body']};spacing:8px;font-size:12px;}}
QCheckBox::indicator {{width:15px;height:15px;border:1px solid rgba(255,255,255,64);border-radius:4px;background:{T['bg']};}}
QCheckBox::indicator:hover {{border-color:{T['accent_soft']};}}
QCheckBox::indicator:checked {{background:{T['accent']};border-color:{T['accent']};}}
QSlider::groove:horizontal {{height:4px;background:#27272a;border-radius:2px;}}
QSlider::sub-page:horizontal {{background:{T['accent']};border-radius:2px;}}
QSlider::handle:horizontal {{width:14px;background:{T['accent']};margin:-5px 0;border-radius:7px;}}
QProgressBar {{background:#1c1c1e;border:0;border-radius:2px;}} QProgressBar::chunk {{background:{T['accent']};border-radius:2px;}}
QScrollArea {{background:transparent;border:0;}}
QScrollBar:vertical {{width:8px;background:transparent;margin:2px 0;}}
QScrollBar::handle:vertical {{background:#27272a;min-height:28px;border-radius:4px;}}
QScrollBar::handle:vertical:hover {{background:#3f3f46;}}
QScrollBar::add-line:vertical,QScrollBar::sub-line:vertical {{height:0;}}
QScrollBar::add-page:vertical,QScrollBar::sub-page:vertical {{background:transparent;}}
QToolTip {{color:{T['text']};background:#141414;border:1px solid {T['line']};padding:5px;}}
'''

GESTURE_GUIDE = (
    ('Sağ işaret', 'İmleç'), ('Sağ iki parmak', 'Kaydır'), ('Sağ yumruk', 'İmleci duraklat'),
    ('Sol çimdik', 'Sol tık / basılı sürükle'), ('Sol V veya başparmak + orta', 'Çift tık'),
    ('Sol yumruk', 'Sağ tık'), ('Sol işaret + serçe', 'Pencereyi taşı (avuç aç: bırak)'),
    ('İki el açık avuç 1 sn', 'Sistemi uyut'), ('İki el yumruk 1 sn', 'Sistemi uyandır'), ('F8', 'Kamera ve kontrolü kapat'),
)


def muted(value, name='Muted'):
    label=QLabel(value);label.setObjectName(name);label.setWordWrap(True)
    return label


def section(value):
    return muted(value.upper(),'SectionLabel')


def build_hud(window):
    w=window
    w.setWindowTitle('REI • Kişisel Asistan')
    w.setStyleSheet(STYLE)
    w.setMinimumSize(1024,700)
    available=QApplication.primaryScreen().availableGeometry()
    w.resize(min(1400,max(1120,available.width()-60)),min(890,max(740,available.height()-70)))
    root=HudBackdrop();w.setCentralWidget(root)
    layout=QVBoxLayout(root);layout.setContentsMargins(T['space_lg'],T['space_md'],T['space_lg'],T['space_sm']);layout.setSpacing(T['space_md'])

    header=QHBoxLayout();header.setSpacing(T['space_sm'])
    brand=QLabel('REI');brand.setObjectName('Brand');header.addWidget(brand)
    header.addWidget(muted('Kişisel Windows asistanı','Subtle'))
    header.addStretch(1)
    w.badge=QLabel('●  Komut bekleniyor');w.badge.setObjectName('Badge')
    header.addWidget(w.badge)
    w.game_button=QPushButton('Oyun modu');w.game_button.setCheckable(True)
    w.game_button.toggled.connect(w.toggle_game_mode);header.addWidget(w.game_button)
    hub_button=QPushButton('Yönetim merkezi');hub_button.clicked.connect(w.open_control_hub);header.addWidget(hub_button)
    layout.addLayout(header)

    columns=QHBoxLayout();columns.setSpacing(T['space_lg']);layout.addLayout(columns,1)

    # Left: plain side menu, then compact settings cards.
    left=QVBoxLayout();left.setContentsMargins(0,0,0,0);left.setSpacing(T['space_md'])
    nav=QVBoxLayout();nav.setSpacing(2)
    for label,kind,callback in (('Komutlar','commands',lambda:w.command.setFocus()),
                                ('Dosyalar','files',w.open_files),('Görevler','tasks',w.open_tasks),
                                ('Geçmiş','tasks',w.open_history),('Ses ayarları','voice',w.open_settings),
                                ('Ayarlar','settings',w.open_settings),('Maskot görünümü','robot',w.show_robot)):
        item=quick_action(label,kind,callback);item.setSizePolicy(QSizePolicy.Expanding,QSizePolicy.Fixed)
        nav.addWidget(item)
    left.addLayout(nav)
    w.telemetry=SystemTelemetry();left.addWidget(w.telemetry)
    model=HudCard('Model ve ses')
    w.model_label=QLabel();w.model_label.setWordWrap(True);model.content.addWidget(w.model_label)
    model.content.addWidget(muted('Bağlantını Ayarlar üzerinden yapılandır.','Subtle'))
    model_button=QPushButton('Model / ses ayarları');model_button.clicked.connect(w.open_settings)
    model.content.addWidget(model_button);left.addWidget(model)
    access=HudCard('Bilgisayar erişimi')
    w.full_access=QCheckBox('Tam bilgisayar erişimi')
    w.full_access.setToolTip('Bu oturumda Windows hesabının dosya ve uygulama araçlarını açar. Silme ve gönderme gibi işlemler ayrıca onaylanır.')
    w.full_access.toggled.connect(set_full_access);access.content.addWidget(w.full_access)
    access.content.addWidget(muted('Windows hesabının izinleri geçerlidir. Silme ve gönderme ayrıca onaylanır.','Subtle'))
    left.addWidget(access)
    cowork=HudCard('Cowork · Gemini')
    w.cowork_mode=QCheckBox('Cowork modu (görevi adım adım yap)')
    w.cowork_mode.setToolTip('Komutlar Gemini ile adım adım yürütülür. Bilgisayar erişimi kapalıysa hiçbir araç çalışmaz; silme, gönderme ve yazma onay ister.')
    cowork.content.addWidget(w.cowork_mode)
    w.cowork_apps=muted('','Subtle');w.cowork_apps.setWordWrap(True);cowork.content.addWidget(w.cowork_apps)
    from ui.cowork_panel import add_app,remove_app,refresh_apps_label
    cowork_row=QHBoxLayout();cowork_row.setSpacing(T['space_sm'])
    add_button=QPushButton('Ekle…');add_button.setToolTip('Uygulama ekle');add_button.clicked.connect(lambda:add_app(w));cowork_row.addWidget(add_button)
    remove_button=QPushButton('Kaldır');remove_button.setToolTip('Uygulama kaldır');remove_button.clicked.connect(lambda:remove_app(w));cowork_row.addWidget(remove_button)
    cowork.content.addLayout(cowork_row)
    refresh_apps_label(w);left.addWidget(cowork)
    left.addWidget(muted(f'REI {__version__} · F8 acil durdur','Subtle'))
    left.addStretch()
    left_column=QWidget();left_column.setFixedWidth(236);left_column.setLayout(left)
    left_scroll=QScrollArea();left_scroll.setWidgetResizable(True);left_scroll.setWidget(left_column)
    left_scroll.setFixedWidth(246);left_scroll.setHorizontalScrollBarPolicy(Qt.ScrollBarAlwaysOff)
    left_scroll.viewport().setStyleSheet('background:transparent');columns.addWidget(left_scroll)

    # Centre: status row, then the chat column capped at 760px with the pill composer at the bottom.
    middle=QVBoxLayout();middle.setSpacing(T['space_sm']);middle.setContentsMargins(0,0,0,0)
    middle.setSizeConstraint(QLayout.SetMinimumSize)
    status_row=QHBoxLayout();status_row.setSpacing(T['space_lg'])
    w.reactor=HudReactor();w.reactor.setMinimumSize(132,128);w.reactor.setMaximumSize(150,150)
    status_row.addWidget(w.reactor)
    clock_column=QVBoxLayout();clock_column.setSpacing(2);clock_column.addStretch()
    w.clock=QLabel();w.clock.setObjectName('Clock');clock_column.addWidget(w.clock)
    w.date_label=muted('');clock_column.addWidget(w.date_label);clock_column.addStretch()
    status_row.addLayout(clock_column,1)
    middle.addLayout(status_row)

    console=QWidget()
    w.console_panel=console
    chat=QVBoxLayout(console);chat.setContentsMargins(0,0,0,0);chat.setSpacing(T['space_sm'])
    chat.setSizeConstraint(QLayout.SetMinimumSize)
    w.transcript=QPlainTextEdit();w.transcript.setObjectName('Transcript');w.transcript.setReadOnly(True)
    w.transcript.setMinimumHeight(96)
    w.transcript.setPlaceholderText('REI ile Türkçe çalış.\n\nYerel komut: kamerayı aç\nYerel komut: not defterini aç\nGelişmiş görevler için modelini Ayarlar’dan bağla.')
    chat.addWidget(w.transcript,1)
    composer=QFrame();composer.setObjectName('Composer')
    composer.setFixedHeight(T['radius_pill']*2);row=QHBoxLayout(composer);row.setContentsMargins(20,10,10,10);row.setSpacing(4)
    w.command=QLineEdit();w.command.setObjectName('ComposerInput');w.command.setPlaceholderText('REI’ye bir şey sor veya komut ver…')
    w.command.returnPressed.connect(w.send);row.addWidget(w.command,1)
    cancel=QPushButton('Durdur');cancel.setObjectName('Ghost');cancel.clicked.connect(w.cancel_current);row.addWidget(cancel)
    w.send_button=QPushButton('Gönder');w.send_button.setObjectName('Primary');w.send_button.clicked.connect(w.send)
    row.addWidget(w.send_button)
    chat.addWidget(composer)
    footer_row=QHBoxLayout();footer_row.setContentsMargins(T['space_md'],0,T['space_md'],0)
    w.progress=muted('Yerel komutlar hazır · Model bağlantısını Ayarlar’dan yapılandır.','Subtle')
    footer_row.addWidget(w.progress,1)
    w.read_responses = QCheckBox('Yanıtları sesli oku')
    w.read_responses.setChecked(ConfigManager.get('tts_read_responses', True) is True)
    w.read_responses.toggled.connect(lambda checked: ConfigManager.set_value('tts_read_responses', checked))
    footer_row.addWidget(w.read_responses)
    chat.addLayout(footer_row)
    middle.addWidget(console,1)
    middle_widget=QWidget();middle_widget.setLayout(middle);middle_widget.setMaximumWidth(T['chat_max_width'])
    middle_widget.setSizePolicy(QSizePolicy.Expanding,QSizePolicy.Preferred)
    center=QHBoxLayout();center.setContentsMargins(0,0,0,0);center.addStretch(0);center.addWidget(middle_widget,1);center.addStretch(0)
    columns.addLayout(center,1)

    # Right: hand control in the same quiet language. Status first, then camera, calibration, gesture list.
    right=QWidget();right.setFixedWidth(300);right_layout=QVBoxLayout(right);right_layout.setContentsMargins(0,0,4,0)
    right_layout.setSpacing(T['space_md']);right_layout.setSizeConstraint(QLayout.SetMinimumSize)
    camera=HudCard('El kontrolü');camera.content.setSpacing(T['space_sm'])
    w.hand_status=muted('El kontrolü kapalı','StatusPill');camera.content.addWidget(w.hand_status)
    w.preview=QLabel('Kamera kapalı\nGörüntü bekleniyor')
    w.preview.setAlignment(Qt.AlignCenter);w.preview.setMinimumSize(252,146)
    w.preview.setStyleSheet(f"background:{T['bg']};border:1px solid {T['line']};border-radius:{T['radius']}px;color:{T['text_dim']};font-size:12px;")
    camera.content.addWidget(w.preview)
    camera_row=QHBoxLayout();camera_row.setSpacing(T['space_sm']);camera_row.addWidget(muted('Kamera'))
    w.camera_index=QSpinBox();w.camera_index.setRange(0,5);w.camera_index.setFixedWidth(58)
    camera_row.addWidget(w.camera_index)
    w.camera_button=QPushButton('Kamerayı aç');w.camera_button.clicked.connect(w.toggle_camera)
    camera_row.addWidget(w.camera_button,1);camera.content.addLayout(camera_row)
    w.camera_status=muted('Kamera isteğinle açılır. F8: acil durdur.','Subtle');camera.content.addWidget(w.camera_status)
    w.gesture_enabled=QCheckBox('El hareketleriyle fareyi kontrol et')
    w.gesture_enabled.toggled.connect(w.set_gesture_control);camera.content.addWidget(w.gesture_enabled)
    smoothing_row=QHBoxLayout();smoothing_row.addWidget(muted('İmleç tepkisi'))
    smoothing_value=QLabel('30');smoothing_value.setObjectName('MetricValue');smoothing_row.addStretch();smoothing_row.addWidget(smoothing_value)
    camera.content.addLayout(smoothing_row)
    w.smoothing=QSlider(Qt.Horizontal);w.smoothing.setRange(10,65);w.smoothing.setValue(30)
    w.smoothing.valueChanged.connect(w.set_smoothing)
    w.smoothing.valueChanged.connect(lambda value:smoothing_value.setText(str(value)))
    camera.content.addWidget(w.smoothing)

    camera.content.addWidget(section('Kalibrasyon'))
    calibrate=QPushButton('Hareket alanını kalibre et (10 sn)')
    def start_calibration():
        if not w.camera:
            w.hand_status.setText('Önce kamerayı aç.')
            return
        w.gesture_enabled.setChecked(False)
        w.camera.calibration_requested.set()
    calibrate.clicked.connect(start_calibration)
    camera.content.addWidget(calibrate)
    camera.content.addWidget(muted('Sağ işaret parmağını rahatça eriştiğin dört köşeye götür. Kalibrasyonda fare kontrolü kapanır.','Subtle'))

    camera.content.addWidget(section('Yüz ve vücut'))
    w.presence_toggles={}
    for key,label,tip in (('face','Yüz ve göz takibi','Yüzü, gözlerin açık olup olmadığını ve nereye baktığını algılar.'),
                          ('body','Kol ve gövde takibi','Omuz, kol ve gövde duruşunu algılar.'),
                          ('focus','Odak modu','Ekrana bakma süreni sayar; dikkat dağılınca, uyuklayınca veya kamburlaşınca uyarır.')):
        box=w.presence_toggles[key]=QCheckBox(label);box.setToolTip(tip)
        box.setChecked(ConfigManager.get(f'presence_{key}', False) is True)
        box.toggled.connect(lambda checked,key=key:(ConfigManager.set_value(f'presence_{key}', checked),w.apply_presence_toggles()))
        camera.content.addWidget(box)
    w.presence_status=muted('Kamera açıkken seçtiğin takip burada görünür.','Subtle');w.presence_status.setWordWrap(True)
    camera.content.addWidget(w.presence_status)
    w.focus_status=muted('Odak modu: kamera bekleniyor','StatusPill');w.focus_status.setVisible(w.presence_toggles['focus'].isChecked())
    camera.content.addWidget(w.focus_status)

    camera.content.addWidget(section('Jestler'))
    gestures=QGridLayout();gestures.setHorizontalSpacing(T['space_md']);gestures.setVerticalSpacing(6);gestures.setColumnStretch(1,1)
    w.gesture_toggles={}
    for key,label in (('double_v','Çift tık V'),('double_pinch','Çift tık orta çimdik'),('right_click','Sağ tık'),
                      ('window','Pencere taşıma'),('scroll','Kaydırma'),('combo','İki el komboları')):
        box=w.gesture_toggles[key]=QCheckBox(label);box.setChecked(ConfigManager.get(f'hand_{key}', True) is True)
        box.setToolTip(label)
        box.toggled.connect(lambda checked,key=key:(ConfigManager.set_value(f'hand_{key}', checked),w.apply_gesture_toggles()))
        index=len(w.gesture_toggles)-1;gestures.addWidget(box,index//2,index%2)
    camera.content.addLayout(gestures)

    rows=''.join(f"<tr><td style='color:{T['text_muted']};padding:3px 12px 3px 0'>{name}</td>"
                 f"<td style='color:{T['text']};padding:3px 0'>{action}</td></tr>" for name,action in GESTURE_GUIDE)
    guide=QLabel(f'<table cellspacing=0>{rows}</table>');guide.setObjectName('GestureGuide')
    guide.setTextFormat(Qt.RichText);guide.setWordWrap(True);guide.setSizePolicy(QSizePolicy.Ignored,QSizePolicy.Minimum)
    guide_button=QPushButton('Hareket listesini gizle');guide_button.setCheckable(True);guide_button.setChecked(True)
    def toggle_guide(checked):
        guide.setVisible(checked)
        guide_button.setText('Hareket listesini gizle' if checked else 'Hareket listesini göster')
    guide_button.toggled.connect(toggle_guide)
    camera.content.addWidget(guide_button);camera.content.addWidget(guide)
    stop=QPushButton('Kamera ve el kontrolünü durdur');stop.setObjectName('Danger');stop.clicked.connect(w.stop_camera)
    camera.content.addWidget(stop);right_layout.addWidget(camera)

    companion=HudCard('Masaüstü maskotu')
    companion_row=QHBoxLayout()
    robot=QLabel();pixmap=QPixmap(ResourceManager.get_bundle_path('resources/mascot/portrait.png'))
    robot.setPixmap(pixmap.scaled(52,52,Qt.KeepAspectRatio,Qt.FastTransformation));companion_row.addWidget(robot)
    companion_row.setSpacing(T['space_md'])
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
    w.camera_scroll.setMinimumWidth(310);w.camera_scroll.setMaximumWidth(320)
    w.camera_scroll.viewport().setStyleSheet('background:transparent');w.camera_scroll.setWidget(right)
    columns.addWidget(w.camera_scroll)

    locale=QLocale(QLocale.Turkish,QLocale.Turkey)
    def refresh():
        now=QDateTime.currentDateTime()
        w.clock.setText(now.toString('HH:mm:ss'))
        w.date_label.setText(locale.toString(now,'dddd, d MMMM yyyy'))
        w.telemetry.refresh()
        w.model_label.setText(f"{str(ConfigManager.get('llm_provider','ollama')).upper()}\n{ConfigManager.get('llm_model','qwen3:8b')}")
    w._hud_timer=QTimer(w);w._hud_timer.setInterval(1000);w._hud_timer.timeout.connect(refresh);w._hud_timer.start()
    refresh()
