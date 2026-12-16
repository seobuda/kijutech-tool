import copy
import unittest

from brain_fuentes_ia import SOURCES, compare


class FuentesIA(unittest.TestCase):
    def test_historial_fallo_y_recuperacion(self):
        state = {}
        documents = {url: marker + ' original' for url, marker in SOURCES.values()}
        base = '2026-12-16'
        self.assertEqual(len(list(compare(state, base, documents.__getitem__))), len(SOURCES))
        snapshot = copy.deepcopy(state)
        self.assertEqual(list(compare(state, base, self.fail)), [])
        self.assertEqual(state, snapshot)
        day = '2026-12-17'
        changed, broken = list(SOURCES)[:2]
        documents[SOURCES[changed][0]] += '\nNovedad'
        documents[SOURCES[broken][0]] = '<html>Forbidden</html>'
        changes = dict(compare(state, day, documents.__getitem__))
        self.assertEqual(set(changes), {changed, broken})
        self.assertIn('Revisar', changes[changed])
        self.assertEqual(state[broken]['huella'], snapshot[broken]['huella'])
        self.assertEqual(state[broken]['historial'], snapshot[broken]['historial'])
        self.assertEqual(list(compare(state, day, self.fail)), [])
        self.assertEqual(len(state[changed]['historial']), 2)
        documents[SOURCES[broken][0]] = SOURCES[broken][1] + ' original'
        self.assertEqual(list(compare(state, day, documents.__getitem__, force=True)), [])
        self.assertEqual(state[broken]['fecha'], day)
        self.assertEqual(list(compare(state, day, documents.__getitem__, force=True)), [])

    def test_error_de_red_conserva_referencia(self):
        def offline(_url):
            raise TimeoutError()
        state = {}
        self.assertEqual(len(list(compare(state, '2026-12-16', offline))), len(SOURCES))
        self.assertTrue(all('huella' not in row for row in state.values()))
        self.assertEqual(list(compare(state, '2026-12-16', offline, force=True)), [])
