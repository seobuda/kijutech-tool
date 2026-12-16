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
        self.spec = dict(id='F0-TEST', intento=1, perfil='ciclo', codigo='42:43', pruebas='17:18')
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
            args = ['taller', 'preparar', 'F0-TEST', 'ciclo', '42:43', '17:18']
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
        self.assertEqual(self.path.read_text(), before.decode().replace('\r\n', '\n').replace(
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

    def test_both_profiles(self):
        for profile in t.PERFILES:
            with self.subTest(profile=profile):
                spec = dict(self.spec, perfil=profile, codigo='1:1', pruebas='1:1')
                job = t.Job(spec)
                job.folder.mkdir(parents=True, exist_ok=True)
                (job.folder / 'inicio').write_text(job.token)
                first = job.fragments()['codigo']
                job.edit('codigo', first, first + '# prueba\n')

                def approve(_):
                    req = json.loads((job.folder / 'solicitud').read_text())
                    with self.assertRaises(ValueError):
                        job.edit('codigo', '# prueba', '# otro')
                    with self.assertRaises(ValueError):
                        t.verify(job.key, '0'*64)
                    with patch('builtins.print'):
                        self.assertTrue(t.verify(job.key, req['huella']))
                    with self.assertRaises(ValueError):
                        t.verify(job.key, req['huella'])

                with patch.object(t.time, 'sleep', side_effect=approve):
                    self.assertEqual(job.request(), 'Prueba superada')
                with self.assertRaises(ValueError):
                    job.request()
                # Solo sobre la copia desechable de esta prueba.
                shutil.copyfile(self.repo / 'scripts' / job.names['codigo'], t.source(job.names['codigo']))
                for n in ('solicitud', 'resultado', 'revision'):
                    (job.folder / n).unlink()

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
