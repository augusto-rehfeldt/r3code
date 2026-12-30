import runpy
import unittest
from pathlib import Path
import re
from unittest.mock import patch

import sync


def load_launcher():
    # Restart.py adds the installed launcher directory to sys.path.
    import importlib.util
    spec = importlib.util.spec_from_file_location('launcher_under_test', Path(__file__).with_name('Launch.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class NightlyTest(unittest.TestCase):
    def test_immediate_install_has_priority_but_not_over_another_install(self):
        import tempfile
        from unittest.mock import Mock
        launcher = load_launcher()
        with tempfile.TemporaryDirectory() as tmp, patch.object(launcher, 'stage', Path(tmp)), patch.object(launcher.psutil, 'virtual_memory', return_value=Mock(percent=65)):
            with launcher.slot(immediate=True) as first:
                self.assertTrue(first)
                with launcher.slot(immediate=True) as next_install:
                    self.assertFalse(next_install)

    def test_legacy_quit_releases_keys_if_foreground_changes(self):
        import sys
        from unittest.mock import Mock, call
        api = Mock()
        api.GetAsyncKeyState.return_value = 0
        gui = Mock()
        gui.GetForegroundWindow.side_effect = [77, 77, 99]
        process = Mock()
        process.GetWindowThreadProcessId.return_value = (5, 123)
        with patch.dict(sys.modules, {'Launch': Mock(), 'win32api': api, 'win32gui': gui, 'win32process': process}), patch.object(sys, 'argv', ['Restart.py', 'version', '123']), patch('time.sleep'):
            ns = runpy.run_path(str(Path(__file__).with_name('Restart.py')))
            with self.assertRaisesRegex(RuntimeError, 'lost focus'):
                ns['quit_shortcut'](Mock(pid=123), 77, 'hold')
            self.assertEqual(api.keybd_event.call_args_list, [call(17,29,0,0), call(81,16,0,0), call(81,16,2,0), call(17,29,2,0)])

    def test_close_to_tray_requests_quit_not_window_close(self):
        import sys, ctypes
        from unittest.mock import Mock
        with patch.dict(sys.modules, {'Launch': Mock()}), patch.object(sys, 'argv', ['Restart.py','version','123']):
            ns = runpy.run_path(str(Path(__file__).with_name('Restart.py')))
        proc = Mock(pid=123)
        quit_app = Mock()
        with patch.dict(ns['request_window_close'].__globals__, desktop_window=lambda _:77, legacy_settings=lambda: {'keepRunningInTray': True}, quit_shortcut=quit_app), patch.object(ctypes, 'WinDLL') as dll:
            ns['request_window_close'](proc, 77)
            quit_app.assert_called_once_with(proc, 77, 'hold')
            dll.return_value.PostMessageW.assert_not_called()

    def test_confirmed_window_survives_a_thread_title_change_during_verification(self):
        import sys, tempfile, contextlib, ctypes
        from unittest.mock import Mock
        launcher = Mock(binary=Path('app.exe'), app=Path('app'))
        launcher.busy.return_value = False
        launcher.install.return_value = True
        launcher.slot.return_value = contextlib.nullcontext(True)
        with tempfile.TemporaryDirectory() as tmp, patch.dict(sys.modules, {'Launch': launcher}), patch.object(sys, 'argv', ['Restart.py','version','123']):
            ns = runpy.run_path(str(Path(__file__).with_name('Restart.py')))
            proc = Mock(pid=123)
            proc.exe.return_value = 'app.exe'
            title = Mock(side_effect=[77, None])
            with patch.dict(ns['run'].__globals__, stage=Path(tmp), legacy_settings=lambda: {}, confirmed_window=title, desktop_window=lambda _:77, check=lambda:['old','version']), patch('psutil.Process',return_value=proc), patch('os.getppid',return_value=123), patch.object(ctypes, 'WinDLL') as dll:
                ns['run']()
                dll.return_value.PostMessageW.assert_called_once_with(77, 0x0010, 0, 0)
                launcher.install.assert_called_once()
                title.assert_called_once_with(proc)
            with patch.dict(ns['request_window_close'].__globals__, desktop_window=lambda _:78), patch.object(ctypes, 'WinDLL') as dll:
                with self.assertRaisesRegex(RuntimeError, 'approved desktop window changed'):
                    ns['request_window_close'](proc, 77)
                dll.return_value.PostMessageW.assert_not_called()

    def test_staged_install_uses_a_local_slot_and_excludes_other_installers(self):
        import tempfile
        Launch = load_launcher()
        from unittest.mock import Mock

        with tempfile.TemporaryDirectory() as tmp, patch.object(Launch, 'stage', Path(tmp)), \
                patch.object(Launch.psutil, 'virtual_memory', return_value=Mock(percent=45)):
            self.assertNotIn('HEAVY_LOCK', str(getattr(Launch, 'lock', '')))
            with Launch.slot() as first:
                self.assertTrue(first)
                with Launch.slot() as second:
                    self.assertFalse(second)
            with Launch.slot() as retry:
                self.assertTrue(retry)

    def test_staged_install_refuses_high_memory_pressure(self):
        import tempfile
        Launch = load_launcher()
        from unittest.mock import Mock

        with tempfile.TemporaryDirectory() as tmp, patch.object(Launch, 'stage', Path(tmp)), \
                patch.object(Launch.psutil, 'virtual_memory', return_value=Mock(percent=85)):
            with Launch.slot() as acquired:
                self.assertFalse(acquired)

    def test_legacy_launcher_requires_desktop_parent_and_never_prompts(self):
        import sys
        from unittest.mock import Mock
        launcher = Mock()
        with patch.dict(sys.modules, {'Launch': launcher}), patch.object(sys, 'argv', ['Restart.py', 'version', '123']):
            ns = runpy.run_path(str(Path(__file__).with_name('Restart.py')))
            with patch('psutil.Process') as proc, patch('os.getppid', return_value=999), patch('ctypes.windll.user32.MessageBoxW',return_value=7) as prompt:
                launcher.binary = Path('app.exe')
                proc.return_value.exe.return_value = 'app.exe'
                with self.assertRaisesRegex(ValueError, 'Missing in-app confirmation'):
                    ns['run']()
                prompt.assert_not_called()
                launcher.install.assert_not_called()

    def test_desktop_handoff_refuses_a_busy_agent_before_exit(self):
        from unittest.mock import Mock
        import sys
        launcher = Mock(stage=Path('staged'), app=Path('app'))
        with patch.dict(sys.modules, {'Launch':launcher}), patch.object(sys,'argv',['Restart.py','version','123','--approved','--desktop']):
            ns = runpy.run_path(str(Path(__file__).with_name('Restart.py')))
        self.assertIn('desktop_handoff',ns)
        proc = Mock()
        with patch.dict(ns['desktop_handoff'].__globals__, active=lambda:1), patch('builtins.print') as signal:
            self.assertFalse(ns['desktop_handoff'](proc, ['old','version']))
            signal.assert_not_called()
            proc.wait.assert_not_called()
            launcher.install.assert_not_called()

    def test_desktop_handoff_requires_explicit_commit_and_close(self):
        from unittest.mock import Mock
        import sys, io
        launcher = Mock(stage=Path('staged'), app=Path('app'))
        with patch.dict(sys.modules, {'Launch':launcher}), patch.object(sys,'argv',['Restart.py','version','123','--approved','--desktop']):
            ns = runpy.run_path(str(Path(__file__).with_name('Restart.py')))
        self.assertIn('desktop_handoff',ns)
        proc = Mock()
        with patch.dict(ns['desktop_handoff'].__globals__, active=lambda:0), patch('builtins.print') as signal, patch.object(sys,'stdin',io.StringIO('')):
            self.assertFalse(ns['desktop_handoff'](proc, ['old','version']))
            signal.assert_called_once_with('ready',flush=True)
            proc.wait.assert_not_called()
            launcher.install.assert_not_called()

    def test_desktop_reopens_unchanged_app_if_work_appears_after_shutdown(self):
        import sys, io
        from unittest.mock import Mock
        launcher = Mock(stage=Path('staged'), app=Path('app'), binary=Path('app/app.exe'))
        launcher.busy.return_value = False
        launcher.installed.return_value = 'old'
        launcher.sha.return_value = 'verified'
        with patch.dict(sys.modules, {'Launch':launcher}), patch.object(sys,'argv',['Restart.py','version','123','--approved','--desktop']):
            ns = runpy.run_path(str(Path(__file__).with_name('Restart.py')))
        job = ['old','version','exe','app','server']
        proc = Mock()
        with patch.dict(ns['desktop_handoff'].__globals__, active=Mock(side_effect=[0,1]),check=lambda:job,log=Mock()), patch('builtins.print'), patch.object(sys,'stdin',io.StringIO('quit\n')):
            self.assertFalse(ns['desktop_handoff'](proc, job))
        proc.wait.assert_called_once_with(timeout=90)
        launcher.install.assert_not_called()
        launcher.open_app.assert_called_once_with(update_failed=True)

    def test_immediate_restart_requires_confirmation_but_never_polls_for_idle(self):
        import sys, io
        from unittest.mock import Mock
        launcher = Mock(stage=Path('staged'), app=Path('app'))
        launcher.busy.return_value = False
        launcher.install.return_value = True
        with patch.dict(sys.modules, {'Launch':launcher}), patch.object(sys,'argv',['Restart.py','version','123','--approved','--desktop','--now']):
            ns = runpy.run_path(str(Path(__file__).with_name('Restart.py')))
        proc = Mock()
        job = ['old','version','exe','app','server']
        with patch.dict(ns['desktop_handoff'].__globals__, active=Mock(return_value=6),check=lambda:job), patch('builtins.print'), patch.object(sys,'stdin',io.StringIO('quit\n')):
            self.assertTrue(ns['desktop_handoff'](proc, job, immediate=True))
        proc.wait.assert_called_once_with(timeout=90)
        launcher.install.assert_called_once_with(job, None)
        launcher.open_app.assert_called_once_with(update_failed=False)

    def test_timeout_racing_exit_recovers_without_installing(self):
        import sys, psutil
        from unittest.mock import Mock
        launcher = Mock(stage=Path('staged'), app=Path('app'))
        launcher.busy.return_value = False
        launcher.installed.return_value = 'old'
        launcher.sha.return_value = 'same'
        with patch.dict(sys.modules, {'Launch':launcher}), patch.object(sys,'argv',['Restart.py','version','123']):
            ns = runpy.run_path(str(Path(__file__).with_name('Restart.py')))
        proc = Mock()
        proc.wait.side_effect = psutil.TimeoutExpired(90)
        with patch.dict(ns['desktop_handoff'].__globals__, request_window_close=lambda proc, hwnd: True,log=Mock()):
            self.assertFalse(ns['desktop_handoff'](proc, ['old'], immediate=True, approved_window=77))
        launcher.install.assert_not_called()
        launcher.open_app.assert_called_once_with(update_failed=True)

    def test_builds_limit_peak_memory_and_workers(self):
        for name in ("build.sh", "web.sh"):
            with self.subTest(name=name):
                script = Path(__file__).with_name(name).read_text()
                high, maximum = map(int, re.search(r"MemoryHigh=(\d+)M -p MemoryMax=(\d+)M", script).groups())
                self.assertLess(high, maximum)
                self.assertIn("T3CODE_WEB_SOURCEMAP=0", script)
                self.assertLessEqual(maximum, 3650)
                self.assertLessEqual(int(re.search(r"--max-old-space-size=(\d+)", script)[1]), 2550)
                for key in ("GOMAXPROCS", "RAYON_NUM_THREADS", "VITEST_MAX_WORKERS"):
                    self.assertRegex(script, rf"\b{key}=1\b")

    def test_numeric_tag_order(self):
        tags = "\n".join(
            "abc\trefs/tags/v0.1.19-nightly." + t
            for t in ("20261229.9", "20261228.999", "20261229.10", "20261229.12-rc")
        )
        self.assertEqual(sync.latest(tags), "0.1.19-nightly.20261229.10")

    def test_never_reuse_existing_build(self):
        prefix = "0.1.19-nightly.20991231."
        self.assertEqual(
            sync.next_version(prefix + "74", prefix + "6992", [prefix + "76"]),
            prefix + "77",
        )

    def test_conflicts_do_not_create_commit(self):
        with (
            patch.object(sync, "contains", return_value=False),
            patch.object(sync, "git", side_effect=RuntimeError("conflict")) as git,
        ):
            with self.assertRaises(RuntimeError):
                sync.merge("a", "b", "subject")
            git.assert_called_once_with("merge-tree", "--write-tree", "a", "b")

    def test_no_duplicate_merge(self):
        with (
            patch.object(sync, "contains", return_value=True),
            patch.object(sync, "git") as git,
        ):
            self.assertEqual(sync.merge("a", "b", "subject"), "a")
            git.assert_not_called()


if __name__ == "__main__":
    unittest.main()
