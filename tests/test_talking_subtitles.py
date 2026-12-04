"""Talking subtitle recognition must reuse ASR without moving cuts or approval."""
import copy
import importlib
import json
from pathlib import Path
import sys
import types
import unittest
from unittest.mock import AsyncMock, patch

ROOT = Path(__file__).resolve().parents[1]

import test_talking_rh as lifecycle
from test_talking_rh import project

routes = importlib.import_module('h3talk_test.talking_rh.routes')


TRANSCRIPT = {
    'model': 'large-v3-turbo',
    'segments': [
        {'start': 0.5, 'end': 2.0, 'text': '大家好'},
        {'start': 3.0, 'end': 5.0, 'text': '今天聊一聊工作流'},
    ],
    'words': [],
}


class SubtitleTests(unittest.IsolatedAsyncioTestCase):
    setUp = lifecycle.LifecycleTests.setUp
    approve = lifecycle.LifecycleTests.approve

    async def invoke(self, method, path, body):
        handlers = {}

        class Router:
            def get(self, route):
                return self.capture('GET', route)

            def post(self, route):
                return self.capture('POST', route)

            def capture(self, verb, route):
                def save(fn):
                    handlers[verb, route] = fn
                    return fn
                return save

        server = types.SimpleNamespace(PromptServer=types.SimpleNamespace(instance=types.SimpleNamespace(routes=Router())))
        request = types.SimpleNamespace(path='/fmh3talk/test', match_info={'pid': self.pid},
                                        json=AsyncMock(return_value=body))
        with patch.dict(sys.modules, server=server), patch.object(routes, 'root', return_value=self.root):
            routes.register()
            return await handlers[method, path](request)

    async def test_recognize_writes_transcript_without_moving_cuts(self):
        self.approve()
        before = project.read_plan(self.root, self.pid)
        fingerprint = project.fingerprint(before)
        cuts = [row['end_sample'] for row in before['segments']]

        def fake_asr(directory, audio_name='vocals.wav'):
            self.assertEqual(audio_name, 'source.wav')
            self.assertTrue((routes.project_path(self.root, self.pid) / 'audio' / 'source.wav').is_file())
            return copy.deepcopy(TRANSCRIPT)

        with patch.object(routes, 'run_asr', side_effect=fake_asr):
            response = await self.invoke('POST', '/fmh3talk/project/{pid}/recognize-subtitles', {})
        value = json.loads(response.text)
        self.assertEqual(response.status, 200)
        self.assertEqual([line['text'] for line in value['phrases']], ['大家好', '今天聊一聊工作流'])
        self.assertEqual(value['model'], 'large-v3-turbo')

        after = project.read_plan(self.root, self.pid)
        self.assertEqual([row['end_sample'] for row in after['segments']], cuts)
        self.assertEqual(project.fingerprint(after), fingerprint)
        self.assertTrue(after['approved'])

        saved = json.loads((self.dir / 'state' / 'transcript.json').read_text(encoding='utf-8'))
        self.assertEqual(saved['segments'], TRANSCRIPT['segments'])

        response = await self.invoke('GET', '/fmh3talk/project/{pid}/subtitles', None)
        cached = json.loads(response.text)
        self.assertEqual([line['text'] for line in cached['phrases']], ['大家好', '今天聊一聊工作流'])

    async def test_recognize_accepts_draft_cuts_without_duration_and_rejects_mismatch(self):
        self.approve()
        plan = project.read_plan(self.root, self.pid)
        cuts = [row['end_sample'] / plan['sample_rate'] for row in plan['segments'][:-1]]
        with patch.object(routes, 'run_asr', return_value=copy.deepcopy(TRANSCRIPT)):
            response = await self.invoke('POST', '/fmh3talk/project/{pid}/recognize-subtitles', {'cuts': cuts})
        self.assertEqual(response.status, 200)
        self.assertEqual(len(json.loads(response.text)['segment_texts']), len(plan['segments']))

        response = await self.invoke('POST', '/fmh3talk/project/{pid}/recognize-subtitles', {'cuts': [1.0, 2.0, 3.0]})
        self.assertEqual(response.status, 400)
        self.assertIn('草稿', json.loads(response.text)['error'])


class PanelTests(unittest.TestCase):
    def test_panel_exposes_subtitle_button_timeline_and_cut_menus(self):
        web = ROOT / 'web'
        html = (web / 'talking_panel.html').read_text(encoding='utf-8')
        js = (web / 'talking_panel.js').read_text(encoding='utf-8')
        self.assertIn('id="recognize-subtitles"', html)
        self.assertIn('>识别口播字幕<', html)
        self.assertIn('id="subtitle-list"', html)
        self.assertIn('id="subtitle-hint"', html)
        self.assertIn("request('recognize-subtitles',{cuts:draftEnds()})", js)
        self.assertIn("request('subtitles')", js)
        self.assertIn('增加前分割线', js)
        self.assertIn('增加后分割线', js)
        self.assertIn('locateSubtitle(line)', js)

    def test_reference_image_supports_double_click_zoom(self):
        web = ROOT / 'web'
        js = (web / 'talking_panel.js').read_text(encoding='utf-8')
        css = (web / 'h3lv.css').read_text(encoding='utf-8')
        self.assertIn('attachReferenceZoom} from \'./progress.js', js)
        self.assertIn("attachReferenceZoom($('reference'),'本次实际使用的参考图')", js)
        self.assertIn('.fmh3lv-image-zoom {', css)
        self.assertIn('cursor: zoom-in', css)


if __name__ == '__main__':
    unittest.main()
