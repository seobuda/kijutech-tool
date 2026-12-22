"""Reservas y canal con tres agentes. Sin red: solo repositorios temporales."""
from contextlib import closing
import json
import multiprocessing
import os
from pathlib import Path
import sqlite3
import subprocess
import sys
import tempfile
from types import SimpleNamespace
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import brain_apoyo
import brain_canal as c
import brain_reservas as r

WAIT = 60


def git(root, *args):
    env = {k: v for k, v in os.environ.items() if not k.upper().startswith('GIT_')}
    subprocess.run(['git', '-C', str(root), *args], env=env, check=True,
                   stdin=subprocess.DEVNULL, capture_output=True, timeout=WAIT)


def hold_worker(usage, case, scope, barrier, go, out):
    """Reserva, avisa y espera la orden de liberar."""
    record = dict(scope, case=case)
    try:
        if barrier is not None:
            barrier.wait(WAIT)
        with r.reserve(usage, record, scope):
            r.event(usage, record, 'inicio')
            out.put((case, 'ok', os.getpid()))
            if not go.wait(WAIT):
                raise RuntimeError('Sin orden de liberar')
            r.event(usage, record, 'fin')
    except r.ReservaError as exc:
        out.put((case, 'error', str(exc)))


def crash_worker(usage, scope):
    # La variable mantiene vivo el generador: sin ella, el recolector libera la reserva.
    held = r.reserve(usage, {'case': 'CAIDO-1'}, scope)
    held.__enter__()
    os._exit(7)


class Base(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.base = Path(temp.name).resolve()
        self.usage = self.base / 'uso'
        self.guard = self.usage / r.GUARD_DIR
        self.repo = self.make_repo('repo')

    def make_repo(self, name):
        root = self.base / name
        root.mkdir()
        git(root, 'init')
        for key, value in (('user.name', 'Prueba'), ('user.email', 'prueba@example.invalid'),
                           ('commit.gpgsign', 'false'),
                           ('core.hooksPath', str(self.base / 'sin-hooks'))):
            git(root, 'config', key, value)
        self.commit(root)
        return root

    def commit(self, root):
        git(root, 'commit', '--allow-empty', '-m', 'prueba')

    def worktree(self):
        path = self.base / 'worktree'
        git(self.repo, 'worktree', 'add', '--detach', str(path))
        return path

    def scope(self, *files, subtask='tarea', root=None):
        return r.make_scope(root or self.repo, subtask, list(files))

    def reserve(self, case, scope=None):
        return r.reserve(self.usage, {'case': case}, scope)

    def rejected(self, case, scope=None, text='ocupado'):
        with self.assertRaisesRegex(r.ReservaError, text):
            with self.reserve(case, scope):
                self.fail('La reserva debia rechazarse')

    def sql(self, statement, *values):
        with closing(sqlite3.connect(str(self.usage / r.DB_NAME))) as db, db:
            return db.execute(statement, values).fetchall()

    def tokens(self):
        return {row[0] for row in self.sql('SELECT token FROM reservas')}

    def assert_free(self):
        self.assertEqual(self.tokens(), set())
        self.assertFalse(self.guard.exists())


class ScopeTests(Base):
    def test_normalizes_and_accepts_next_literals(self):
        scope = self.scope('.\\App\\[accountId]\\Page.tsx', 'app/[accountid]//page.tsx')
        self.assertEqual(scope['files'], ['app/[accountid]/page.tsx'])

    def test_rejects_unsafe_paths(self):
        for path in ('', ' ', '.', '/a', '\\\\srv\\c\\a', 'C:\\a', 'C:a', '../a', 'a/../b',
                     'a.py:ads', 'a*.py', 'a?.py', 'a.py.', 'a.py ', 'dir /a', 'NUL',
                     'con.txt', 'x/COM1', '.git/config'):
            with self.subTest(path=path), self.assertRaises(r.ReservaError):
                self.scope(path)

    def test_rejects_bad_subtask_empty_files_and_subdirectory(self):
        for subtask in ('', '../x', 'a b', None):
            with self.subTest(subtask=subtask), self.assertRaises(r.ReservaError):
                self.scope('a.py', subtask=subtask)
        for files in ([], 'a.py', None):
            with self.subTest(files=files), self.assertRaises(r.ReservaError):
                r.make_scope(self.repo, 'tarea', files)
        sub = self.repo / 'sub'
        sub.mkdir()
        with self.assertRaises(r.ReservaError):
            self.scope('a.py', root=sub)

    def test_rejects_internal_link(self):
        real, link = self.repo / 'real', self.repo / 'enlace'
        real.mkdir()
        try:
            link.symlink_to(real, target_is_directory=True)
        except (OSError, NotImplementedError):
            if os.name != 'nt':
                self.skipTest('El sistema no permite enlaces')
            import _winapi
            try:
                _winapi.CreateJunction(str(real), str(link))
            except OSError:
                self.skipTest('El sistema no permite enlaces ni junctions')
        with self.assertRaisesRegex(r.ReservaError, 'enlace'):
            self.scope('enlace/nuevo.py')
        self.assertEqual(self.scope('real/nuevo.py')['files'], ['real/nuevo.py'])

    def test_rejects_forged_scope_and_changed_head(self):
        scope = self.scope('a.py')
        other = self.make_repo('otro')
        for change in ({'base': '0' * 40}, {'repo': str(other / '.git')}, {'root': str(other)},
                       {'files': ['A.py']}, {'files': ['../a']}, {'files': []}, {'extra': 1}):
            with self.subTest(change=change):
                self.rejected('UNO-1', dict(scope, **change), '')
        self.commit(self.repo)
        self.rejected('UNO-1', scope, 'no coincide')
        self.assertFalse(self.guard.exists())


class ReservationTests(Base):
    def test_three_disjoint_and_fourth_rejected(self):
        one, two, three, four = (self.scope(name) for name in ('a.py', 'b.py', 'c.py', 'd.py'))
        with self.reserve('UNO-1', one):
            with self.reserve('DOS-2', two):
                with self.reserve('TRES-3', three):
                    self.assertEqual(len(self.tokens()), 3)
                    self.rejected('CUATRO-4', four)
                with self.reserve('CUATRO-4', four):
                    self.assertEqual(len(self.tokens()), 3)
            self.assertTrue(self.guard.exists())
            with self.reserve('TRES-3', three):
                pass
        self.assert_free()

    def test_overlaps_and_siblings(self):
        with self.reserve('UNO-1', self.scope('src/Dir/a.py')):
            for path in ('SRC/DIR/A.PY', 'src\\dir\\a.py', 'src', 'src/dir', 'src/dir/a.py/x'):
                with self.subTest(path=path):
                    self.rejected('DOS-2', self.scope(path))
            with self.reserve('DOS-2', self.scope('src/dir/a.pyx', 'src/dir2')):
                pass

    def test_identity_and_stable_session(self):
        first = self.scope('a.py')
        with self.reserve('UNO-1', first) as one:
            self.rejected('UNO-1', self.scope('b.py'))
            with self.reserve('DOS-2', self.scope('b.py')) as two:
                self.assertNotEqual(one['session_key'], two['session_key'])
            with self.reserve('UNO-1', self.scope('b.py', subtask='otra')) as three:
                self.assertNotEqual(one['session_key'], three['session_key'])
        with self.reserve('UNO-1', self.scope('c.py')) as again:
            self.assertEqual(one['session_key'], again['session_key'])
            self.assertNotEqual(one['token'], again['token'])

    def test_worktrees_share_logical_paths(self):
        tree = self.worktree()
        with self.reserve('UNO-1', self.scope('a.py')):
            self.rejected('DOS-2', self.scope('A.py', root=tree))
            with self.reserve('DOS-2', self.scope('b.py', root=tree)):
                pass

    def test_different_repositories_allow_same_name(self):
        other = self.make_repo('otro')
        with self.reserve('UNO-1', self.scope('a.py')):
            with self.reserve('UNO-1', self.scope('a.py', root=other)):
                self.assertEqual(len(self.tokens()), 2)

    def test_legacy_is_exclusive_both_ways(self):
        scope = self.scope('a.py')
        with self.reserve('UNO-1') as record:
            self.assertEqual(record['session_key'], 'caso-UNO-1')
            self.rejected('DOS-2', scope)
            self.rejected('DOS-2')
        with self.reserve('UNO-1', scope):
            self.rejected('DOS-2')
        self.assert_free()

    def test_old_guard_is_never_removed(self):
        self.guard.mkdir(parents=True)
        self.rejected('UNO-1')
        self.rejected('UNO-1', self.scope('a.py'))
        self.assertTrue(self.guard.is_dir())

    def test_corrupt_marker_blocks_and_is_kept(self):
        held = self.reserve('UNO-1', self.scope('a.py'))
        held.__enter__()
        (self.guard / r.GUARD_MARK).write_text('otro', 'ascii')
        self.rejected('DOS-2', self.scope('b.py'), 'candado')
        with self.assertRaises(r.ReservaError):
            held.__exit__(None, None, None)
        self.assertEqual((self.guard / r.GUARD_MARK).read_text('ascii'), 'otro')
        self.assertEqual(len(self.tokens()), 1)

    def test_corrupt_row_or_database_blocks(self):
        with self.reserve('UNO-1', self.scope('a.py')):
            self.sql('UPDATE reservas SET archivos = ?', '{')
            self.rejected('DOS-2', self.scope('b.py'), 'corrupta')
        database = self.usage / r.DB_NAME
        content = b'esto no es sqlite ' * 100
        database.write_bytes(content)
        self.rejected('DOS-2', self.scope('b.py'), 'no disponible')
        self.assertEqual(database.read_bytes(), content)
        self.assertFalse(self.guard.exists())

    def test_exception_releases_only_own(self):
        with self.reserve('UNO-1', self.scope('a.py')) as one:
            with self.assertRaisesRegex(ValueError, 'fallo'):
                with self.reserve('DOS-2', self.scope('b.py')):
                    raise ValueError('fallo')
            self.assertEqual(self.tokens(), {one['token']})
            self.assertTrue(self.guard.exists())
        self.assert_free()

    def test_failed_insert_undoes_own_guard(self):
        with patch.object(r, '_now', side_effect=OSError('disco')):
            self.rejected('UNO-1', None, 'no disponible')
        self.assertFalse(self.guard.exists())
        with self.reserve('UNO-1'):
            pass


class ProcessTests(Base):
    def setUp(self):
        super().setUp()
        self.mp = multiprocessing.get_context('spawn')
        self.go = self.mp.Event()
        self.out = self.mp.Queue()
        self.addCleanup(self.out.close)

    def start(self, target, *args):
        process = self.mp.Process(target=target, args=args)
        process.start()
        self.addCleanup(self.stop, process)
        return process

    @staticmethod
    def stop(process):
        if process.is_alive():
            process.terminate()
        process.join(WAIT)

    def finish(self, process, code=0):
        process.join(WAIT)
        self.assertFalse(process.is_alive(), 'El proceso no termino')
        self.assertEqual(process.exitcode, code)

    def test_three_processes_and_fourth_rejected(self):
        workers = [self.start(hold_worker, self.usage, case, self.scope(name), None,
                              self.go, self.out)
                   for case, name in (('UNO-1', 'a.py'), ('DOS-2', 'b.py'), ('TRES-3', 'c.py'))]
        results = [self.out.get(timeout=WAIT) for _ in workers]
        self.assertEqual([item[1] for item in results], ['ok', 'ok', 'ok'], results)
        self.rejected('CUATRO-4', self.scope('d.py'))
        rows = self.sql('SELECT objetivo, pid FROM reservas')
        self.assertEqual(set(rows), {(case, pid) for case, _, pid in results})
        self.go.set()
        for worker in workers:
            self.finish(worker)
        lines = (self.usage / r.LOG_NAME).read_text('utf-8').splitlines()
        events = sorted((item['case'], item['event']) for item in map(json.loads, lines))
        self.assertEqual(events, [('DOS-2', 'fin'), ('DOS-2', 'inicio'),
                                  ('TRES-3', 'fin'), ('TRES-3', 'inicio'),
                                  ('UNO-1', 'fin'), ('UNO-1', 'inicio')])
        self.assert_free()

    def test_race_for_same_file_has_one_winner(self):
        barrier = self.mp.Barrier(2)
        workers = [self.start(hold_worker, self.usage, case, self.scope('a.py'), barrier,
                              self.go, self.out) for case in ('UNO-1', 'DOS-2')]
        # El ganador retiene la reserva hasta que ambos hayan contestado.
        results = [self.out.get(timeout=WAIT) for _ in workers]
        self.assertEqual(sorted(item[1] for item in results), ['error', 'ok'], results)
        loser = next(item for item in results if item[1] == 'error')
        self.assertIn('ocupado', loser[2])
        self.go.set()
        for worker in workers:
            self.finish(worker)
        self.assert_free()

    def test_crash_keeps_reservation(self):
        self.finish(self.start(crash_worker, self.usage, self.scope('a.py')), 7)
        crashed = self.tokens()
        self.assertEqual(len(crashed), 1)
        self.rejected('DOS-2', self.scope('a.py'))
        self.rejected('DOS-2')
        with self.reserve('DOS-2', self.scope('b.py')):
            pass
        self.assertEqual(self.tokens(), crashed)
        self.assertTrue(self.guard.exists())


class ChannelTests(Base):
    def setUp(self):
        super().setUp()
        self.calls = []
        self.reply = dict(result='privado', usage=dict(input_tokens=3),
                          modelUsage={'claude-opus-5-6': {}, 'texto secreto': {}})
        original = subprocess.run

        def run(cmd, *args, **kwargs):
            if cmd[0] == 'git':
                return original(cmd, *args, **kwargs)
            self.assertEqual(cmd[0], 'claude')
            self.calls.append((cmd, kwargs))
            return SimpleNamespace(returncode=0, stdout=json.dumps(self.reply))

        def start(patcher):
            self.addCleanup(patcher.stop)
            return patcher.start()

        start(patch.object(c, 'USAGE', self.usage))
        start(patch.object(c.shutil, 'which', return_value='claude'))
        self.configure = start(patch.object(c, 'configure_proxy'))
        self.server = start(patch.object(c, 'Proxy')).return_value.__enter__.return_value
        self.server.allowed, self.server.denied = 1, 0
        start(patch.object(subprocess, 'run', side_effect=run))
        start(patch('builtins.print'))
        self.case = start(patch.object(c, 'take_case', return_value='UNO-1'))
        c.switch('claude')

    def ask(self, scope):
        return c.ask('claude', 'reservado', task='desarrollo', scope=scope)

    def log(self):
        return (self.usage / r.LOG_NAME).read_text('utf-8')

    def test_sessions_controls_and_log(self):
        one, two = self.scope('a.py'), self.scope('b.py', subtask='otra')
        for scope in (one, two, self.scope('c.py')):
            self.assertEqual(self.ask(scope), 'privado')
        first, second, third = (cmd for cmd, _ in self.calls)
        session = first[first.index('--session-id') + 1]
        self.assertNotEqual(session, second[second.index('--session-id') + 1])
        self.assertEqual(session, third[third.index('--resume') + 1])
        folders = [kwargs['cwd'] for _, kwargs in self.calls]
        self.assertEqual(folders[0], folders[2])
        self.assertNotEqual(folders[0], folders[1])
        for cmd, kwargs in self.calls:
            self.assertEqual(cmd[cmd.index('--model') + 1], 'claude-opus-5-6')
            self.assertEqual(cmd[cmd.index('--tools') + 1], '')
            self.assertIn('--safe-mode', cmd)
            self.assertIn('--strict-mcp-config', cmd)
            self.assertEqual(kwargs['timeout'], 100)
        self.assertEqual(self.configure.call_count, 3)
        self.assertNotRegex(self.log(), 'secreto|privado|reservado')
        last = json.loads(self.log().splitlines()[-1])
        self.assertEqual((last['event'], last['models'], last['tokens'], last['files']),
                         ('fin', ['claude-opus-5-6'], {'input_tokens': 3}, ['c.py']))

    def test_denied_proxy_stops_exchange(self):
        self.server.denied = 1
        with self.assertRaisesRegex(RuntimeError, 'proxy'):
            self.ask(self.scope('a.py'))
        self.assert_free()

    def test_quota_blocks_new_calls_without_retry(self):
        self.reply = dict(is_error=True, api_error_status=429)
        with c.opus_slot('desarrollo', scope=self.scope('a.py')):
            self.case.return_value = 'DOS-2'
            with self.assertRaisesRegex(RuntimeError, 'Límite'):
                self.ask(self.scope('b.py'))
            self.assertEqual(c.mode(), 'codex')
            with self.assertRaisesRegex(RuntimeError, 'relevo'):
                self.ask(self.scope('c.py'))
        self.assertEqual(len(self.calls), 1)
        last = json.loads(self.log().splitlines()[-1])
        self.assertEqual((last['case'], last['event']), ('UNO-1', 'fin'))
        self.assert_free()

    def test_mode_is_checked_before_launch(self):
        self.configure.side_effect = lambda *_: c.switch('codex')
        with self.assertRaisesRegex(RuntimeError, 'relevo'):
            self.ask(self.scope('a.py'))
        self.assertEqual(self.calls, [])
        self.assert_free()

    def test_log_failure_releases_reservation(self):
        log = self.usage / r.LOG_NAME
        log.mkdir()
        with self.assertRaises(r.ReservaError):
            self.ask(self.scope('a.py'))
        self.assertEqual(self.calls, [])
        self.assert_free()
        log.rmdir()
        self.assertEqual(self.ask(self.scope('a.py')), 'privado')

    def test_cli_requires_subtask_and_files_together(self):
        for extra in (['--subtarea', 'x'], ['--archivo', 'a.py']):
            with self.subTest(extra=extra), patch.object(sys, 'argv', ['apoyo', 'UNO-1', *extra]), \
                    patch('sys.stderr'), self.assertRaises(SystemExit) as caught:
                brain_apoyo.main()
            self.assertEqual(caught.exception.code, 2)
        self.assertEqual(self.calls, [])


if __name__ == '__main__':
    unittest.main()
