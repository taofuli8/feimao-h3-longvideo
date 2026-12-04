import json
import sys
import tempfile
import types
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, patch

import numpy as np
import soundfile as sf

from test_plugin import core, controller, routes, sample_plan


class PanelParityTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.plan = sample_plan()
        self.plan.update(approved=True, run_status='completed', final_video='old-final.mp4')
        self.plan['approved_fingerprint'] = core.fingerprint(self.plan)
        for index, row in enumerate(self.plan['segments']):
            row['job'] = {'backend': 'runninghub', 'status': 'completed', 'task_id': str(100+index), 'video': f'old-{index}.mp4'}
        self.directory = core.project_path(self.root, self.plan['id'])
        self.directory.mkdir()
        core.write_plan(self.root, self.plan)

    async def invoke(self, action, body, method='POST'):
        handlers = {}
        class Router:
            def get(self, path): return self.capture('GET', path)
            def post(self, path): return self.capture('POST', path)
            def capture(self, method, path):
                def save(fn): handlers[method, path] = fn; return fn
                return save
        server = types.SimpleNamespace(routes=Router())
        with patch.dict(sys.modules, server=types.SimpleNamespace(PromptServer=types.SimpleNamespace(instance=server))), \
             patch.object(routes, 'data_root', return_value=self.root), \
             patch.object(controller, 'queued_ids', return_value=set()), \
             patch.object(routes, 'record_error'), \
             patch.object(controller, 'start', side_effect=AssertionError('Must not submit generation')):
            routes.register_routes()
            request = types.SimpleNamespace(match_info={'project_id': self.plan['id']}, json=AsyncMock(return_value=body))
            return await handlers[method, '/fmh3lv/project/{project_id}/'+action](request)

    async def test_analysis_backfills_missing_full_song_waveform(self):
        audio = self.directory/"audio"
        audio.mkdir(exist_ok=True)
        wave = np.sin(np.linspace(0, 200*np.pi, 3000, dtype=np.float32)).astype(np.float32)[:, None]
        sf.write(audio/"source.wav", wave, 100, subtype="FLOAT")
        sf.write(audio/"vocals.wav", wave*0.5, 100, subtype="FLOAT")
        state = self.directory/"state"
        state.mkdir(exist_ok=True)
        (state/"analysis.json").write_text(json.dumps(
            {"schema": 2, "duration": 30, "waveform": [], "phrases": [], "sections": [], "rhythm": {}},
            ensure_ascii=False), encoding="utf-8")
        response = await self.invoke("analysis", None, method="GET")
        payload = json.loads(response.text)
        self.assertTrue(payload["waveform"]["original"])
        self.assertTrue(payload["waveform"]["vocals"])
        saved = json.loads((state/"analysis.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["waveform"], payload["waveform"])

    async def test_recognize_lyrics_refreshes_text_without_moving_cuts(self):
        state = self.directory/"state"
        state.mkdir(exist_ok=True)
        (state/"analysis.json").write_text(
            json.dumps({"phrases": [], "sections": [], "rhythm": {}}, ensure_ascii=False), encoding="utf-8")
        transcript = {"segments": [
            {"start": 0.5, "end": 3.0, "text": "跳过花惹了白"},
            {"start": 12.0, "end": 15.0, "text": "月下举杯敬沧海"},
        ], "words": [{"word": "跳", "start": 0.5, "end": 0.8}], "model": "large-v3-turbo"}
        boundaries = [row["end_sample"] for row in self.plan["segments"]]
        fingerprint = core.fingerprint(self.plan)
        with patch.object(routes, "run_asr", return_value=transcript):
            response = await self.invoke("recognize-lyrics",
                {"segments": [{"end": 10}, {"end": 20}, {"end": 30}]})
        payload = json.loads(response.text)
        self.assertEqual([line["text"] for line in payload["phrases"]],
                         ["跳过花惹了白", "月下举杯敬沧海"])
        self.assertEqual(payload["segment_texts"], ["跳过花惹了白", "月下举杯敬沧海", ""])
        saved = json.loads((state/"transcript.json").read_text(encoding="utf-8"))
        self.assertEqual(saved["model"], "large-v3-turbo")
        analysis = json.loads((state/"analysis.json").read_text(encoding="utf-8"))
        self.assertEqual(len(analysis["phrases"]), 2)
        updated = core.read_plan(self.root, self.plan["id"])
        self.assertEqual([row["end_sample"] for row in updated["segments"]], boundaries)
        self.assertEqual([row["text"] for row in updated["segments"]],
                         ["跳过花惹了白", "月下举杯敬沧海", ""])
        self.assertTrue(updated["approved"])
        self.assertEqual(core.fingerprint(updated), fingerprint)

    async def test_mark_redo_keeps_old_take_and_other_segments_without_starting(self):
        response = await self.invoke('retry', {'index': 1})
        self.assertEqual(response.status, 200)
        saved = core.read_plan(self.root, self.plan['id'])
        self.assertTrue(saved['segments'][1]['needs_regeneration'])
        self.assertEqual(saved['segments'][1]['job'], self.plan['segments'][1]['job'])
        self.assertEqual(saved['segments'][0], self.plan['segments'][0])
        self.assertEqual(saved['segments'][2], self.plan['segments'][2])
        self.assertTrue(saved['final_stale'])
        self.assertEqual(saved['final_video'], 'old-final.mp4')
        self.assertEqual(saved['approved_fingerprint'], core.fingerprint(saved))

    async def test_pending_task_cannot_be_replaced(self):
        self.plan['segments'][1]['job']['status'] = 'submitted'
        core.write_plan(self.root, self.plan)
        before = (self.directory/'state/segments.json').read_bytes()
        self.assertEqual((await self.invoke('retry', {'index': 1})).status, 400)
        self.assertEqual((self.directory/'state/segments.json').read_bytes(), before)

    async def test_recovery_binds_only_unknown_task_and_does_not_generate(self):
        self.plan['segments'][1]['job'] = {'backend': 'runninghub', 'status': 'creating_unknown'}
        core.write_plan(self.root, self.plan)
        self.assertEqual((await self.invoke('rh-recover', {'index': 1, 'task_id': '123456'})).status, 200)
        saved = core.read_plan(self.root, self.plan['id'])
        self.assertEqual(saved['segments'][1]['job']['task_id'], '123456')
        self.assertEqual(saved['segments'][1]['job']['status'], 'submitted')
        self.assertEqual(saved['segments'][0], self.plan['segments'][0])
        self.assertEqual((await self.invoke('rh-recover', {'index': 0, 'task_id': '999'})).status, 400)

    def test_settings_select_saved_backend_and_never_expose_credentials_or_prompts(self):
        graph = {'1': {'class_type': 'Sampler', 'inputs': {'seed': 123, 'steps': 6, 'api_key': 'SECRET', 'prompt': 'PRIVATE'}}}
        path = self.directory/'state/queue_snapshot.json'
        for remote in (False, True):
            snapshot = {'backend': 'runninghub' if remote else 'local', 'prompt': graph,
                        'remote_graph': {'2': {'class_type': 'RH-Sampler', 'inputs': {'seed': 456}}},
                        'remote': {'workflow_id': '789', 'api_key': 'SECRET'}}
            path.write_text(json.dumps(snapshot), encoding='utf-8')
            before = path.read_bytes()
            value = routes.generation_settings(self.root, self.plan['id'])
            self.assertEqual(value['nodes'][0]['values']['seed'], 456 if remote else 123)
            self.assertEqual(value['backend'], 'RunningHub' if remote else '本地')
            self.assertNotIn('SECRET', json.dumps(value))
            self.assertNotIn('PRIVATE', json.dumps(value))
            self.assertEqual(path.read_bytes(), before)

    def test_settings_without_snapshot_is_explicit(self):
        value = routes.generation_settings(self.root, self.plan['id'])
        self.assertFalse(value['recorded'])
        self.assertEqual(value['nodes'], [])

    def test_reference_thumbnails_support_double_click_zoom(self):
        web = Path(__file__).resolve().parent.parent/'web'
        helper = (web/'progress.js').read_text(encoding='utf-8')
        materials = (web/'materials.js').read_text(encoding='utf-8')
        panel = (web/'h3lv.js').read_text(encoding='utf-8')
        css = (web/'h3lv.css').read_text(encoding='utf-8')
        self.assertIn('export function attachReferenceZoom', helper)
        self.assertIn('event.key === \'Escape\'', helper)
        self.assertIn('fmh3lv-image-zoom', helper)
        self.assertIn('attachReferenceZoom(image, `图${position+1}`)', materials)
        self.assertIn('attachReferenceZoom(image, `图${position + 1}`)', panel)
        self.assertIn('.fmh3lv-image-zoom {', css)
        self.assertIn('cursor: zoom-in', css)
