"""Validated sprite atlas geometry and timing; no GUI or image dependencies."""
from dataclasses import dataclass
import re

FRAME_MARKER = '::rei-frame:'


def frame_rect(width, height, columns, rows, index):
    if any(type(value) is not int for value in (width,height,columns,rows,index)):
        raise ValueError('Sprite geometry must contain integers')
    if min(columns,rows)<1 or width<columns or height<rows or not 0<=index<columns*rows:
        raise ValueError('Sprite frame outside atlas')
    column,row=index%columns,index//columns
    x,y=column*width//columns,row*height//rows
    return x,y,(column+1)*width//columns-x,(row+1)*height//rows-y


@dataclass(frozen=True)
class AtlasSpec:
    filename: str
    columns: int
    rows: int
    animations: dict
    durations: dict
    aliases: dict

    @classmethod
    def parse(cls,data):
        if not isinstance(data,dict) or data.get('version')!=1:
            raise ValueError('Unsupported sprite manifest')
        filename=data.get('file','')
        if not isinstance(filename,str) or not re.fullmatch(r'[A-Za-z0-9_-]+\.png',filename):
            raise ValueError('Atlas filename must be local PNG')
        columns,rows=data.get('columns'),data.get('rows')
        if type(columns)is not int or type(rows)is not int or min(columns,rows)<1 or columns*rows>256:
            raise ValueError('Invalid atlas grid')
        animations,durations,aliases=data.get('animations',{}),data.get('durations_ms',{}),data.get('aliases',{})
        if not isinstance(animations,dict) or not {'idle','walk','talk','think','sleep'}<=animations.keys():
            raise ValueError('Required mascot animation missing')
        for name,frames in animations.items():
            if not isinstance(name,str) or not isinstance(frames,list) or not frames:
                raise ValueError('Empty sprite animation')
            if any(type(index)is not int or not 0<=index<columns*rows for index in frames):
                raise ValueError('Invalid sprite frame index')
            timing=durations.get(name)
            if not isinstance(timing,list) or len(timing)!=len(frames) or any(type(ms)is not int or not 50<=ms<=10000 for ms in timing):
                raise ValueError('Invalid sprite timing')
        if not isinstance(aliases,dict) or any(not isinstance(name,str) or not isinstance(target,str) or target not in animations for name,target in aliases.items()):
            raise ValueError('Invalid animation alias')
        return cls(filename,columns,rows,animations,durations,aliases)

    def tokens(self,path):
        groups={name:[f'{path}{FRAME_MARKER}{index}' for index in frames] for name,frames in self.animations.items()}
        groups.update({name:list(groups[target]) for name,target in self.aliases.items()})
        return groups

    def duration(self,animation,index):
        target=self.aliases.get(animation,animation)
        values=self.durations[target]
        return values[index%len(values)]


def effective_animation(current,thinking,talking,available):
    if current in {'idle','sit'}:
        if thinking and 'think' in available:
            return 'think'
        if talking and 'talk' in available:
            return 'talk'
    return current
