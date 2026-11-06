"""Deterministic CPU state-machine benchmark; never opens camera or injects input."""
import argparse
import json
import math
import platform
import statistics
import sys
import time
import tracemalloc
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from rei.hands import HandController


def landmarks(x):
    points = [(.5, .75, 0.) for _ in range(21)]
    points[0], points[4] = (.5,.9,0.), (.18,.55,0.)
    for mcp, pip, tip, px in ((5,6,8,.35),(9,10,12,.45),(13,14,16,.55),(17,18,20,.65)):
        points[mcp], points[pip], points[tip] = (px,.65,0.), (px,.5,0.), (px,.72,0.)
    points[8] = (x,.2,0.)
    return points


def benchmark(frames=10000):
    controller = HandController()
    samples, events = [], 0
    # Pre-generate bounded deterministic landmark inputs; no detector/model/camera here.
    inputs = [{'Right': landmarks(.35+.04*math.sin(i/20)), 'Left': landmarks(.35)} for i in range(180)]
    tracemalloc.start()
    start = time.perf_counter()
    for i in range(frames):
        hands = {} if i % 97 == 0 else inputs[i % len(inputs)]
        tick = time.perf_counter_ns()
        events += len(controller.update(hands, i/30, enabled=True))
        samples.append((time.perf_counter_ns()-tick)/1e6)
    elapsed = time.perf_counter()-start
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    samples.sort()
    return {'kind':'synthetic_state_machine_only', 'python':platform.python_version(),
        'platform':platform.platform(), 'frames':frames, 'events':events,
        'elapsed_seconds':elapsed, 'mean_processing_ms':statistics.mean(samples),
        'p95_processing_ms':samples[min(len(samples)-1,int(.95*len(samples)))],
        'p99_processing_ms':samples[min(len(samples)-1,int(.99*len(samples)))],
        'traced_peak_bytes':peak, 'instrumentation':'perf_counter_ns + tracemalloc enabled',
        'physical_camera_fps':'SKIP: no camera opened',
        'sensor_to_display_latency':'SKIP: requires physical measurement',
        'gesture_accuracy':'SKIP: synthetic inputs do not measure real recognition accuracy',
        'input_injection':'none', 'gpu_vram':'not measured; no model loaded'}


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--frames',type=int,default=10000)
    parser.add_argument('--output',type=Path)
    args = parser.parse_args()
    if not 1 <= args.frames <= 1000000: parser.error('frames must be 1..1000000')
    result = benchmark(args.frames)
    output = json.dumps(result,ensure_ascii=False,indent=2)
    if args.output:
        args.output.parent.mkdir(parents=True,exist_ok=True)
        args.output.write_text(output+'\n',encoding='utf-8')
    print(output)
