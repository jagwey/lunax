"""Read-only atlas rendering. Source PNGs stay unchanged; alignment happens in Qt."""
from functools import lru_cache
import json
from pathlib import Path

import numpy as np
from PySide6.QtCore import Qt, QRect
from PySide6.QtGui import QImage, QPainter
from core.resource_manager import ResourceManager
from rei.mascot import AtlasSpec, FRAME_MARKER, frame_rect


@lru_cache(maxsize=1)
def default_atlas():
    path=Path(ResourceManager.get_bundle_path('resources/mascot/atlas.json'))
    spec=AtlasSpec.parse(json.loads(path.read_text(encoding='utf-8')))
    sheet=path.parent/spec.filename
    if not sheet.is_file():
        raise FileNotFoundError('Mascot atlas missing')
    return spec,str(sheet)


@lru_cache(maxsize=2)
def _sheet(path):
    image=QImage(path)
    if image.isNull() or not image.hasAlphaChannel():
        raise ValueError('Mascot atlas must be transparent RGBA')
    return image


def _dominant_bounds(image):
    """Run-length connected components align the figure, ignoring isolated dust."""
    rgba=image.convertToFormat(QImage.Format_RGBA8888)
    pixels=np.frombuffer(rgba.constBits(),np.uint8).reshape(rgba.height(),rgba.bytesPerLine())
    mask=pixels[:,3:rgba.width()*4:4]>128
    parents=[];areas=[];bounds=[];previous=[]
    def find(index):
        while parents[index]!=index:
            parents[index]=parents[parents[index]]
            index=parents[index]
        return index
    def merge(a,b):
        a,b=find(a),find(b)
        if a==b:return a
        parents[b]=a;areas[a]+=areas[b]
        x0,y0,x1,y1=bounds[a];u0,v0,u1,v1=bounds[b]
        bounds[a]=(min(x0,u0),min(y0,v0),max(x1,u1),max(y1,v1))
        return a
    for y,row in enumerate(mask):
        padded=np.empty(row.size+2,dtype=np.int8);padded[0]=padded[-1]=0;padded[1:-1]=row
        edges=np.flatnonzero(np.diff(padded))
        current=[]
        for start,end in zip(edges[::2],edges[1::2]):
            start,end=int(start),int(end)
            node=len(parents);parents.append(node);areas.append(end-start);bounds.append((start,y,end,y+1))
            for left,right,other in previous:
                if right<start:continue
                if left>end:break
                merge(node,other)
            current.append((start,end,node))
        previous=current
    roots=[index for index,parent in enumerate(parents) if index==parent]
    if not roots:
        raise ValueError('Empty mascot frame')
    x0,y0,x1,y1=bounds[max(roots,key=lambda index:areas[index])]
    return QRect(x0,y0,x1-x0,y1-y0)


@lru_cache(maxsize=64)
def frame_image(token):
    path,index=token.rsplit(FRAME_MARKER,1)
    spec,default_path=default_atlas()
    if Path(path).resolve() not in {Path(default_path).resolve(), (Path(default_path).parent/'motion.png').resolve()}:
        raise ValueError('Unexpected mascot sheet')
    image=_sheet(path)
    rectangle=QRect(*frame_rect(image.width(),image.height(),spec.columns,spec.rows,int(index)))
    frame=image.copy(rectangle)
    bounds=_dominant_bounds(frame)
    side=min(image.width()//spec.columns,image.height()//spec.rows)
    canvas=QImage(side,side,QImage.Format_RGBA8888);canvas.fill(Qt.transparent)
    painter=QPainter(canvas)
    painter.drawImage(max(0,(side-bounds.width())//2),max(0,side-bounds.height()-3),frame.copy(bounds))
    painter.end()
    return canvas


def animation_tokens(spec, path):
    groups = spec.tokens(path)
    motion = str(Path(path).parent / 'motion.png')
    for name in ('idle', 'fall', 'climb'):
        groups[name] = [f'{motion}{FRAME_MARKER}{index}' for index in spec.animations[name]]
    return groups


def verify_atlas():
    import hashlib
    spec,path=default_atlas()
    groups=animation_tokens(spec,path)
    distinct={}
    for name in spec.animations:
        hashes=set()
        for token in groups[name]:
            image=frame_image(token)
            if image.isNull() or image.pixelColor(0,0).alpha()!=0:
                raise ValueError('Mascot frame transparency invalid')
            hashes.add(hashlib.sha256(image.constBits()).hexdigest())
        if len(hashes)<2:
            raise ValueError('Mascot animation contains no distinct frames: '+name)
        distinct[name]=len(hashes)
    return {'ok':True,'animation_groups':len(spec.animations),
            'source_frames':len({frame for frames in spec.animations.values() for frame in frames}),
            'distinct_frames':distinct,'compatibility_aliases':len(spec.aliases),'pose_names':len(groups)}
