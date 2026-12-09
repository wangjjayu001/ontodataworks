"""Single-use prewarm lifecycle, identity reservation and cancellation regressions."""
import sys
from pathlib import Path
import tempfile
import threading
import time
import unittest
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parent.parent
sys.path[:0] = [str(ROOT / 'backend'), str(ROOT / 'scripts')]
from codex_bridge import Bridge, ReadySessions, PendingConnection
from app.model_runtime import MODEL_CONTRACT_VERSION, STAGE_SCHEMAS, canonical_hash, ModelRuntimeError


class PrewarmTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.items = []
        self.guard = threading.Lock()

    def tearDown(self):
        self.temp.cleanup()

    def factory(self, timeout=20):
        with self.guard:
            path = Path(self.temp.name) / str(len(self.items))
            path.mkdir()
            session = MagicMock()
            session.process.poll.return_value = None
            self.items.append((session, path))
        return session, path

    def test_each_checkout_has_a_distinct_empty_thread_and_is_never_reused(self):
        pool = ReadySessions(self.factory, 'model-a')
        try:
            first, second = pool.acquire(), pool.acquire()
            self.assertIsNot(first[0], second[0])
            for session, path in (first, second):
                session.initialize.assert_called_once()
                session.prepare_thread.assert_called_once_with('model-a', path)
                self.assertGreater(session.deadline, time.monotonic())
                ReadySessions.dispose((session, path))
                self.assertFalse(path.exists())
        finally:
            pool.close()
            pool.executor.shutdown(wait=True)
        self.assertTrue(all(not path.exists() for _, path in self.items))

    def test_initialization_failure_is_cleaned_and_not_automatically_retried(self):
        def broken(timeout=20):
            item = self.factory(timeout)
            item[0].initialize.side_effect = ModelRuntimeError('MODEL_CONFIG_MISMATCH', 'bad config')
            return item
        pool = ReadySessions(broken, 'model-a')
        try:
            with self.assertRaises(ModelRuntimeError) as error:
                pool.acquire()
            self.assertEqual(error.exception.code, 'MODEL_CONFIG_MISMATCH')
        finally:
            pool.close()
            pool.executor.shutdown(wait=True)
        self.assertTrue(all(not path.exists() for _, path in self.items))

    def test_dead_ready_process_is_destroyed_without_executing_a_turn(self):
        def dead(timeout=20):
            item = self.factory(timeout)
            item[0].process.poll.return_value = 1
            return item
        pool = ReadySessions(dead, 'model-a')
        try:
            with self.assertRaises(ModelRuntimeError) as error:
                pool.acquire()
            self.assertEqual(error.exception.code, 'MODEL_PROCESS_FAILED')
        finally:
            pool.close()
            pool.executor.shutdown(wait=True)
        for session, path in self.items:
            session.turn.assert_not_called()
            self.assertFalse(path.exists())

    def test_shutdown_disposes_initializations_that_finish_after_close(self):
        gate = threading.Event()
        def delayed(timeout=20):
            item = self.factory(timeout)
            item[0].initialize.side_effect = lambda: gate.wait(2)
            return item
        pool = ReadySessions(delayed, 'model-a')
        pool.close()
        gate.set()
        pool.executor.shutdown(wait=True)
        self.assertTrue(all(not path.exists() for _, path in self.items))
        with self.assertRaises(ModelRuntimeError):
            pool.acquire()

    def bridge(self):
        bridge = object.__new__(Bridge)
        bridge.active = {}
        bridge.active_lock = threading.Lock()
        bridge.progress = {}
        bridge.progress_lock = threading.Lock()
        bridge.slots = threading.BoundedSemaphore(2)
        bridge.selection = MagicMock(return_value={'model': 'model-a'})
        return bridge

    def body(self):
        return {'request_id': 'test-request', 'stage': 'explain', 'input': {},
                'data_classification': 'synthetic', 'model_contract_version': MODEL_CONTRACT_VERSION,
                'output_schema_hash': canonical_hash(STAGE_SCHEMAS['explain'])}

    def test_cancel_during_acquisition_never_sends_user_input(self):
        bridge = self.bridge()
        item = self.factory()
        item[0].cancel_event = threading.Event()
        item[0].interrupt.side_effect = item[0].cancel_event.set
        def acquire(model):
            reply = bridge.cancel('test-request')
            self.assertTrue(reply['cancel_requested'])
            self.assertFalse(reply['turn_started'])
            return item
        bridge.acquire_session = acquire
        with self.assertRaises(ModelRuntimeError) as error:
            bridge.invoke(self.body())
        self.assertEqual(error.exception.code, 'MODEL_CANCELLED')
        item[0].turn.assert_not_called()
        self.assertEqual(bridge.active, {})
        self.assertEqual(bridge.request_progress('test-request')['phase'], 'CANCELLED')
        self.assertTrue(bridge.slots.acquire(blocking=False))
        self.assertTrue(bridge.slots.acquire(blocking=False))

    def test_duplicate_request_cannot_remove_the_original_reservation(self):
        bridge = self.bridge()
        original = PendingConnection()
        bridge.active['test-request'] = original
        bridge.report_progress('test-request', 'MODEL_RUNNING')
        with self.assertRaises(ModelRuntimeError) as error:
            bridge.invoke(self.body())
        self.assertEqual(error.exception.code, 'MODEL_REQUEST_IN_PROGRESS')
        self.assertIs(bridge.active['test-request'], original)
        self.assertEqual(bridge.request_progress('test-request')['phase'], 'MODEL_RUNNING')

    def test_failed_acquisition_releases_the_concurrency_slot(self):
        bridge = self.bridge()
        bridge.acquire_session = MagicMock(side_effect=RuntimeError('process spawn failed'))
        with self.assertRaises(RuntimeError):
            bridge.invoke(self.body())
        self.assertEqual(bridge.active, {})
        self.assertTrue(bridge.slots.acquire(blocking=False))
        self.assertTrue(bridge.slots.acquire(blocking=False))

    def test_third_request_cannot_exceed_the_two_run_limit(self):
        bridge = self.bridge()
        bridge.slots.acquire()
        bridge.slots.acquire()
        bridge.acquire_session = MagicMock()
        with self.assertRaises(ModelRuntimeError) as error:
            bridge.invoke(self.body())
        self.assertEqual(error.exception.code, 'MODEL_BUSY')
        bridge.acquire_session.assert_not_called()

    def test_catalog_refresh_uses_an_empty_ready_session_without_new_initialization(self):
        bridge = self.bridge()
        bridge.catalog = None
        bridge.catalog_lock = threading.Lock()
        bridge.pool_lock = threading.RLock()
        bridge.configuration = MagicMock(public={'source': 'codex-user-config'})
        bridge.cli_version = 'synthetic-test'
        session, path = self.factory()
        session.rpc.return_value = {'data': [{'id': 'model-a', 'isDefault': True}]}
        bridge.ready_sessions = MagicMock()
        bridge.ready_sessions.resolve.return_value = session, path
        with patch.object(bridge, 'session') as spawn:
            catalog = bridge.models()
        self.assertEqual(catalog['models'][0]['id'], 'model-a')
        bridge.ready_sessions.reserve.assert_called_once()
        session.initialize.assert_not_called()
        spawn.assert_not_called()
        session.close.assert_called_once()
        self.assertFalse(path.exists())


if __name__ == '__main__':
    unittest.main()
