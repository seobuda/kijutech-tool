import json
from pathlib import Path
import sys
import tempfile
import threading
import unittest
from unittest.mock import Mock

sys.path.insert(0, str(Path(__file__).resolve().parent))
from brain_ciclo import Control


def answer(state, text='Ejemplo de prueba'):
    return json.dumps(dict(estado=state, texto=text))


class Cycle(unittest.TestCase):
    line = '/encargo F0-T1 Comprueba el criterio ficticio'

    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        self.call = Mock()
        self.events = []
        self.control = Control(self.folder, self.call, self.events.append)

    def finish(self, *answers):
        self.call.side_effect = answers
        self.control.command(self.line)
        self.control.thread.join(3)
        self.assertFalse(self.control.thread.is_alive())
        return self.control.command('/ciclo')

    def test_idle(self):
        for line in ['F0-RECIBIDO', 'hola', '/encargo', '/parar', '/ciclo', '/encargo F1 x']:
            self.control.command(line)
        self.call.assert_not_called()
        self.assertEqual(list(self.folder.iterdir()), [])

    def test_close_duplicate_and_privacy(self):
        self.assertIn('CERRADO', self.finish(answer('ENTREGA'), answer('CERRAR')))
        another = Control(self.folder, self.call)
        self.assertIn('ya utilizado', another.command(self.line))
        self.assertEqual(self.call.call_count, 2)
        data = next(self.folder.glob('*.log')).read_text(encoding='utf8')
        self.assertIn('CERRADO', data)
        self.assertNotIn('criterio ficticio', data)
        self.assertNotIn('Ejemplo', data)

    def test_correction(self):
        state = self.finish(answer('ENTREGA', 'primera'), answer('CORREGIR', 'falta SHA'),
                            answer('ENTREGA', 'segunda'), answer('CERRAR'))
        self.assertIn('CERRADO', state)
        calls = self.call.call_args_list
        self.assertEqual([x.args[0] for x in calls], ['claude','codex']*2)
        self.assertIn('falta SHA', calls[2].args[1])
        self.assertTrue(all('criterio ficticio' in x.args[1] for x in calls))

    def test_cap(self):
        answers = []
        for i in range(3):
            answers.extend([answer('ENTREGA', str(i)), answer('CORREGIR')])
        self.assertIn('agotadas', self.finish(*answers))
        self.assertEqual(self.call.call_count, 6)

    def test_repeat(self):
        self.assertIn('repetida', self.finish(answer('ENTREGA','Sin cambio'), answer('CORREGIR'),
                                              answer('ENTREGA','SIN  CAMBIO')))
        self.assertEqual(self.call.call_count, 3)

    def test_repeat_unicode_canonical(self):
        composed = 'Decisión sí'
        decomposed = 'Decisión  sí'
        composed = 'Decisión sí'
        decomposed = 'Decisión sí'
        composed = 'Decisi' + chr(0xF3) + 'n s' + chr(0xED)
        decomposed = 'Decisio' + chr(0x301) + 'n si' + chr(0x301)
        self.assertNotEqual(composed, decomposed)
        self.assertIn('repetida', self.finish(answer('ENTREGA', composed), answer('CORREGIR'),
                                              answer('ENTREGA', decomposed)))
        self.assertEqual(self.call.call_count, 3)

    def test_accent_still_distinct(self):
        result = self.finish(answer('ENTREGA', 'Respuesta s' + chr(0xED)), answer('CORREGIR'),
                             answer('ENTREGA', 'Respuesta si'), answer('CERRAR'))
        self.assertIn('CERRADO', result)
        self.assertEqual(self.call.call_count, 4)

    def test_escalate(self):
        self.assertIn('DECISIÓN', self.finish(answer('ESCALAR')))
        self.assertEqual(self.call.call_count, 1)

    def test_no_self_approval(self):
        self.assertIn('no válida', self.finish(answer('CERRAR')))
        self.assertEqual(self.call.call_count, 1)

    def test_ack(self):
        self.assertIn('no válida', self.finish('RECIBIDO'))
        self.assertEqual(self.call.call_count, 1)

    def test_ack_in_json(self):
        self.assertIn('no válida', self.finish(answer('ENTREGA', '¡Recibido!')))
        self.assertEqual(self.call.call_count, 1)

    def test_failure(self):
        self.assertIn('DETENIDO', self.finish(RuntimeError('simulado')))
        self.assertEqual(self.call.call_count, 1)

    def test_cancel(self):
        started = threading.Event()
        resume = threading.Event()
        def wait(*_):
            started.set()
            resume.wait(3)
            return answer('ENTREGA')
        self.call.side_effect = wait
        self.control.command(self.line)
        self.assertTrue(started.wait(2))
        self.assertIn('activo', self.control.command(self.line.replace('T1','T2')))
        second = Control(self.folder, self.call)
        self.assertIn('activo', second.command(self.line.replace('T1','T3')))
        self.control.command('/parar')
        resume.set()
        self.control.close()
        self.assertIn('PARADO', self.control.state)
        self.assertEqual(self.call.call_count, 1)


if __name__ == '__main__':
    unittest.main()
