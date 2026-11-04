import copy
import json
from pathlib import Path
import unittest
from rei.mascot import AtlasSpec, frame_rect, effective_animation

MANIFEST=Path(__file__).resolve().parents[1]/'desktop/resources/mascot/atlas.json'


class MascotAtlasTests(unittest.TestCase):
    def setUp(self):
        self.data=json.loads(MANIFEST.read_text())
        self.spec=AtlasSpec.parse(self.data)

    def test_odd_image_dimensions_are_partitioned_without_lost_edges(self):
        rectangles=[frame_rect(1122,1402,4,5,index) for index in range(20)]
        self.assertEqual(sum(w*h for x,y,w,h in rectangles),1122*1402)
        x,y,w,h=rectangles[-1]
        self.assertEqual((x+w,y+h),(1122,1402))
        self.assertEqual(rectangles[0],(0,0,280,280))

    def test_frame_and_manifest_reject_out_of_bounds_or_untrusted_paths(self):
        for index in (-1,20,True):
            with self.assertRaises(ValueError):frame_rect(1122,1402,4,5,index)
        for key,value in (('file','../outside.png'),('rows',0),('columns',True)):
            data=copy.deepcopy(self.data);data[key]=value
            with self.assertRaises(ValueError):AtlasSpec.parse(data)
        data=copy.deepcopy(self.data);data['animations']['idle']=[100]
        with self.assertRaises(ValueError):AtlasSpec.parse(data)

    def test_five_unique_groups_and_compatibility_behaviors(self):
        tokens=self.spec.tokens('atlas.png')
        self.assertEqual(len(tokens),20)
        self.assertEqual(len({token for name in self.spec.animations for token in tokens[name]}),20)
        self.assertNotEqual(tokens['climb'],tokens['walk'])
        self.assertNotEqual(tokens['fall'],tokens['walk'])
        self.assertEqual(tokens['sit'],tokens['sleep'])
        self.assertNotEqual(tokens['idle'],tokens['talk'])
        self.assertNotEqual(tokens['greet'],tokens['success'])
        self.assertEqual(len(tokens['listen']),4)

    def test_reaction_timings_are_bounded(self):
        for animation in ('greet', 'success', 'error', 'listen', 'wake'):
            self.assertEqual(
                len(self.spec.animations[animation]),
                len(self.spec.durations[animation]),
            )
            self.assertTrue(all(50 <= ms <= 10000 for ms in self.spec.durations[animation]))

    def test_idle_blink_and_sleep_have_deliberate_timing(self):
        self.assertGreaterEqual(self.spec.duration('idle',0),1000)
        self.assertLessEqual(self.spec.duration('idle',1),150)
        self.assertGreater(self.spec.duration('sleep',0),self.spec.duration('walk',0))
        self.assertEqual(self.spec.duration('climb',0),160)

    def test_real_state_selects_thinking_and_talking_without_stopping_walk(self):
        available=self.spec.tokens('atlas.png')
        self.assertEqual(effective_animation('idle',True,True,available),'think')
        self.assertEqual(effective_animation('idle',False,True,available),'talk')
        self.assertEqual(effective_animation('walk',True,True,available),'walk')
        self.assertEqual(effective_animation('idle',False,False,available),'idle')
