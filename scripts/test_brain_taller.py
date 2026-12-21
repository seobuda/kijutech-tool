"""Pruebas locales. Git desechable y transporte simulado, sin llamar a los proveedores."""
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import brain_taller as t


class Taller(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name).resolve()
        self.enterContext(patch.object(t.canal, 'USAGE', self.root / 'usage'))
        self.enterContext(patch('brain_canal.take_case', return_value='TEST-1'))
        t.canal.switch('claude')
        self.repo, self.wt = self.root / 'repo', self.root / 'copia'
        self.repo.mkdir()
        self.git('init', '-q', '-b', 'main')
        scripts = self.repo / 'scripts'
        scripts.mkdir()
        for path in Path(__file__).parent.glob('*brain*.py'):
            shutil.copyfile(path, scripts / path.name)
        self.git('add', 'scripts')
        self.git('-c', 'user.email=f0@example.invalid', '-c', 'user.name=F0', 'commit', '-qm', 'base')
        self.git('worktree', 'add', '-q', '-b', 'codex/prueba', str(self.wt))
        root = patch.object(t.brain, 'ROOT', self.wt)
        root.start()
        self.addCleanup(root.stop)
        lines = (self.wt / 'scripts' / 'brain_ciclo.py').read_text(encoding='utf8').splitlines()
        start = next(i for i, line in enumerate(lines, 1) if line.startswith('def parse('))
        self.spec = dict(id='F0-TEST', intento=1, perfil='ciclo', codigo=f'{start}:{start+1}', pruebas='17:18')
        self.record = dict(id='F0-TEST', intento=1, rama='codex/prueba', base=t.brain.sha('HEAD'),
                           tipo='desarrollo', texto='Criterio ficticio')
        self.order = t.brain.registry() / 'encargos' / 'F0-TEST-001.pedido.json'
        self.order.parent.mkdir(parents=True)
        self.order.write_text(json.dumps(self.record))
        self.job = t.Job(self.spec)
        self.path = self.wt / 'scripts' / self.job.names['codigo']

    def git(self, *args):
        return subprocess.check_output(['git', '-C', str(self.repo), *args], stderr=subprocess.PIPE)

    def test_scope_and_identity(self):
        for span in ('0:1', '1:81', '2:1', '1:1:2', '../', '9999:9999'):
            with self.assertRaises(ValueError):
                t.section('a\nb', span)
        for key, attempt in (('F0-../', 1), ('F0-X', 4), ('F0-X', 0), ('F1-X', 1)):
            with self.assertRaises(ValueError):
                t.key(key, attempt)
        with self.assertRaises(ValueError):
            t.guard('main', self.job.base)
        with self.assertRaises(ValueError):
            t.guard(self.job.branch, '0' * 40)
        self.order.write_text(json.dumps(dict(self.record, tipo='consulta')))
        with self.assertRaises(ValueError):
            t.Job(self.spec)

    def test_preview_not_authority(self):
        with patch.object(t, 'launch') as launch:
            args = ['taller', 'preparar', 'F0-TEST', 'ciclo', self.spec['codigo'], self.spec['pruebas']]
            with patch.object(sys, 'argv', args), patch('builtins.print'):
                self.assertEqual(t.main(), 0)
            self.order.write_text(json.dumps(dict(self.record, texto='Otro encargo')))
            with patch.object(sys, 'argv', args + ['--enviar', self.job.token]):
                with self.assertRaises(ValueError):
                    t.main()
            launch.assert_not_called()
        self.order.with_name('F0-TEST-001.respuesta.json').touch()
        with self.assertRaises(ValueError):
            t.Job(self.spec)

    def test_only_selected_text(self):
        job = self.job
        before = self.path.read_bytes()
        reply = t.dispatch(job, 'tools/call', dict(name='leer'))
        self.assertNotIn('class Control', str(reply))
        self.assertEqual(len(t.TOOLS), 3)
        for key, old in [('codigo', 'class Control'), ('../x', 'def'), ('pruebas', ''), ('codigo', ' ')]:
            with self.assertRaises(ValueError):
                job.edit(key, old, 'x')
        with self.assertRaises(SyntaxError):
            job.edit('codigo', 'def parse', '!!!')
        with self.assertRaises(ValueError):
            t.dispatch(job, 'tools/call', dict(name='probar', arguments={'cmd': 'nada'}))
        self.assertEqual(self.path.read_bytes(), before)
        job.edit('codigo', 'def parse', '# prueba\ndef parse')
        self.assertEqual(self.path.read_bytes(), before)
        self.assertEqual(job.texts()[self.path.name].replace('\r\n', '\n'), before.decode().replace('\r\n', '\n').replace(
            'def parse', '# prueba\ndef parse', 1))
        self.path.write_text('# cambio ajeno\n')
        with self.assertRaises(ValueError):
            job.edit('codigo', '# prueba', '# sustituir')
        self.assertEqual(self.path.read_text(), '# cambio ajeno\n')

    def test_read_exact_marks_and_disable_code(self):
        spec = dict(self.spec, codigo='-', pruebas='1:1')
        job = t.Job(spec)
        self.assertEqual(job.fragments()['codigo'], '')
        with self.assertRaises(ValueError):
            job.edit('codigo', 'a', 'b')
        job.edit('pruebas', job.fragments()['pruebas'], "import json  # a\u0301\n")
        returned = t.dispatch(job, 'tools/call', dict(name='leer'))['content'][0]['text']
        self.assertIn(r'\u0301', returned)
        literal = json.loads(returned)['pruebas']
        self.assertEqual(literal, "import json  # a\u0301\n")
        job.edit('pruebas', literal, 'import json\n')
        self.assertEqual(job.fragments()['pruebas'], 'import json\n')

    def test_hardlink_and_dirty(self):
        outside = self.root / 'otro'
        outside.hardlink_to(self.path)
        with self.assertRaises(ValueError):
            self.job.check()
        (self.wt / 'nuevo.txt').touch()
        with self.assertRaises(ValueError):
            t.Job(self.spec)

    def test_only_one_run(self):
        self.job.folder.mkdir(parents=True)
        with patch('shutil.which', return_value='claude'):
            with self.assertRaises(FileExistsError):
                t.launch(self.job)
        self.assertFalse((self.job.folder.parent / 'activo').exists())

    def test_launch_uses_opus_once(self):
        # MODELOS-001. Sin red: se intercepta el lanzamiento antes de contactar con nadie.
        real, launched = subprocess.run, []

        def fake(cmd, *args, **kwargs):
            if cmd[0] != 'claude':
                return real(cmd, *args, **kwargs)
            launched.append(cmd)
            raise RuntimeError('simulado')

        with patch('shutil.which', return_value='claude'), \
                patch.object(t.sp, 'run', side_effect=fake), patch('builtins.print'):
            with self.assertRaisesRegex(RuntimeError, 'simulado'):
                t.launch(self.job)
        self.assertEqual(len(launched), 1)
        cmd = launched[0]
        self.assertEqual(cmd[cmd.index('--model') + 1], 'claude-opus-5-6')
        self.assertEqual(cmd.count('--model'), 1)
        self.assertIn('--restricted', cmd)
        self.assertEqual(cmd[cmd.index('--max-turns') + 1], '12')
        self.assertTrue((self.job.folder / 'cerrado').exists())
        self.assertFalse((self.job.folder.parent / 'activo').exists())

    def test_both_profiles(self):
        for profile in t.PERFILES:
            with self.subTest(profile=profile):
                spec = dict(self.spec, perfil=profile, codigo='1:1', pruebas='1:1')
                job = t.Job(spec)
                job.folder.mkdir(parents=True, exist_ok=True)
                (job.folder / 'inicio').write_text(job.token)
                first = job.fragments()['codigo']
                original = t.read(job.names['codigo'])
                job.edit('codigo', first, first + '# prueba\n')

                def approve(_):
                    req = json.loads((job.folder / 'solicitud').read_text())
                    with patch('builtins.print') as output:
                        t.show_draft(job.folder)
                    self.assertIn('# prueba', str(output.call_args_list))
                    self.assertIn(req['huella'], str(output.call_args_list))
                    with self.assertRaises(ValueError):
                        job.edit('codigo', '# prueba', '# otro')
                    with self.assertRaises(ValueError):
                        t.verify(job.key, '0'*64)
                    self.assertEqual(t.read(job.names['codigo']), original)
                    with patch('builtins.print'):
                        self.assertTrue(t.verify(job.key, req['huella']))
                    with self.assertRaises(ValueError):
                        t.verify(job.key, req['huella'])

                with patch.object(t.time, 'sleep', side_effect=approve):
                    self.assertEqual(job.request(), 'Prueba superada')
                with self.assertRaises(ValueError):
                    job.request()
                self.assertEqual(t.read(job.names['codigo']), job.texts()[job.names['codigo']])
                # Solo sobre la copia desechable de esta prueba.
                shutil.copyfile(self.repo / 'scripts' / job.names['codigo'], t.source(job.names['codigo']))
                for n in ('solicitud', 'resultado', 'revision', 'borrador.json'):
                    (job.folder / n).unlink()

    def test_unreviewed_draft_is_not_imported_even_after_timeout(self):
        for profile in t.PERFILES:
            with self.subTest(profile=profile):
                spec = dict(self.spec, perfil=profile, codigo='1:1', pruebas='-')
                job = t.Job(spec)
                job.folder.mkdir(parents=True)
                (job.folder / 'inicio').write_text(job.token)
                first = job.fragments()['codigo']
                job.edit('codigo', first, first + 'raise RuntimeError("borrador")\n')
                def check_imports():
                    subprocess.run([*t.PY, '-c', 'import sys; sys.path.insert(0,sys.argv[1]); '
                                    'import brain_nativo, brain_terminales, brain_mcp, importlib; '
                                    'importlib.reload(brain_mcp)', str(self.wt / 'scripts')], check=True)
                check_imports()
                with patch.object(t.time, 'sleep'):
                    self.assertIn('Sin prueba', job.request())
                req = json.loads((job.folder / 'solicitud').read_text())
                with self.assertRaises(ValueError):
                    t.verify(job.key, req['huella'])
                check_imports()
                self.assertFalse(t.brain.git('status', '--porcelain'))
                shutil.rmtree(job.folder)

    def test_failed_checks_leave_both_files_untouched(self):
        job = t.Job(dict(self.spec, codigo='1:1', pruebas='1:1'))
        job.folder.mkdir(parents=True)
        (job.folder / 'inicio').write_text(job.token)
        for label in job.names:
            first = job.fragments()[label]
            job.edit(label, first, first + '# revisión\n')
        job.edit('pruebas', '# revisión', 'raise RuntimeError("prueba fallida")')

        def approve(_):
            req = json.loads((job.folder / 'solicitud').read_text())
            with patch('builtins.print'):
                self.assertFalse(t.verify(job.key, req['huella']))

        with patch.object(t.time, 'sleep', side_effect=approve):
            self.assertIn('Prueba fallida', job.request())
        self.assertFalse(t.brain.git('status', '--porcelain'))

    def test_modified_draft_cannot_be_applied(self):
        job = self.job
        job.folder.mkdir(parents=True)
        (job.folder / 'inicio').write_text(job.token)
        job.edit('codigo', 'def parse', '# prueba\ndef parse')

        def tamper(_):
            req = json.loads((job.folder / 'solicitud').read_text())
            (job.folder / 'borrador.json').write_text(json.dumps(job.originals))
            with self.assertRaises(ValueError):
                t.verify(job.key, req['huella'])
            self.assertFalse((job.folder / 'revision').exists())
            (job.folder / 'cerrado').touch()

        with patch.object(t.time, 'sleep', side_effect=tamper):
            self.assertIn('Sin prueba', job.request())
        self.assertFalse(t.brain.git('status', '--porcelain'))

    def test_conflict_on_second_file_preserves_external_edit(self):
        job = self.job
        originals = job.originals
        texts = {name: value + '# prueba\n' for name, value in originals.items()}
        other = t.source(job.names['pruebas'])
        other.write_text('# ajeno\n')
        with self.assertRaises(ValueError):
            t.apply_reviewed(job.folder, self.record, originals, texts)
        self.assertEqual(t.read(self.path.name), originals[self.path.name])
        self.assertEqual(other.read_text(), '# ajeno\n')

    def test_result_during_last_second(self):
        job = self.job
        job.folder.mkdir(parents=True)
        (job.folder / 'inicio').write_text(job.token)
        job.edit('codigo', 'def parse', '# prueba\ndef parse')
        ticks = 0

        def finish(_):
            nonlocal ticks
            ticks += 1
            if ticks == 180:
                req = json.loads((job.folder / 'solicitud').read_text())
                with patch('builtins.print'):
                    self.assertTrue(t.verify(job.key, req['huella']))

        with patch.object(t.time, 'sleep', side_effect=finish):
            self.assertEqual(job.request(), 'Prueba superada')
        self.assertEqual(ticks, 180)

    def test_denies_modified_snapshot(self):
        job = self.job
        job.folder.mkdir(parents=True)
        (job.folder / 'inicio').write_text(job.token)
        job.edit('codigo', 'def parse', '# prueba\ndef parse')

        def change(_):
            req = json.loads((job.folder / 'solicitud').read_text())
            self.path.write_text('# ajeno')
            with self.assertRaises(ValueError):
                t.verify(job.key, req['huella'])
            self.assertFalse((job.folder / 'revision').exists())
            (job.folder / 'cerrado').touch()

        with patch.object(t.time, 'sleep', side_effect=change):
            self.assertIn('Sin prueba', job.request())


if __name__ == '__main__':
    unittest.main()
