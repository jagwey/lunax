# -*- mode: python ; coding: utf-8 -*-
"""PyInstaller spec for Lunax Native Desktop (dist/Lunax/Lunax.exe)."""


a = Analysis(
    ['lunax_desktop.py'],
    pathex=[],
    binaries=[],
    datas=[
        ('dashboard', 'dashboard'),
        ('server', 'server'),
        ('lunax', 'lunax'),
        ('rei', 'rei'),
        ('devices', 'devices'),
        ('VERSION', '.'),
        ('packaging/assets/rei.ico', 'packaging/assets'),
    ],
    hiddenimports=[
        'lunax',
        'rei.guard',
        'rei.android',
        'segno',
        'python_multipart',
        'multipart',
        'uvicorn.logging',
        'uvicorn.loops.auto',
        'uvicorn.protocols.http.auto',
        'uvicorn.protocols.websockets.auto',
        'uvicorn.lifespan.on',
    ],
    hookspath=[],
    hooksconfig={},
    runtime_hooks=[],
    excludes=[],
    noarchive=False,
    optimize=0,
)
pyz = PYZ(a.pure)

exe = EXE(
    pyz,
    a.scripts,
    [],
    exclude_binaries=True,
    name='Lunax',
    debug=False,
    bootloader_ignore_signals=False,
    strip=False,
    upx=True,
    console=False,
    disable_windowed_traceback=False,
    argv_emulation=False,
    target_arch=None,
    codesign_identity=None,
    entitlements_file=None,
    icon=['dashboard/mascot/kazuha.ico'],
)
coll = COLLECT(
    exe,
    a.binaries,
    a.datas,
    strip=False,
    upx=True,
    upx_exclude=[],
    name='Lunax',
)
