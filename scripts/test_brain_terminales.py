import sys
from pathlib import Path
import socket
import threading
import unittest
import tempfile
import json
from unittest.mock import patch
import subprocess

sys.path.insert(0, str(Path(__file__).resolve().parent))
from brain_terminales import conversation, demo, TEST
from brain_canal import Proxy, Tunnel, clean
import brain_mcp
import brain_vigila as vigila
import brain_nativo


class Vigilancia(unittest.TestCase):
    def test_sin_duplicar(self):
        state = ({'F0': ('f0', 'a'*40)}, {'F0-001': 'pendiente'})
        self.assertEqual(vigila.changes(state, state), [])
        self.assertIn('cambio de rama', vigila.changes(state, ({'F0': ('otra', 'a'*40)}, state[1]))[0])
        self.assertIn('sin validar', vigila.changes(state, (state[0], {'F0-001': 'sin validar'}))[0])

    def test_historial_real(self):
        base = vigila.brain.sha('0c70986')
        target = vigila.brain.sha('b75f412')
        before = ({'Integración': ('main', base)}, {})
        after = ({'Integración': ('main', target)}, {})
        self.assertIn('10 archivos', vigila.changes(before, after)[0])
        self.assertIn('divergente', vigila.changes(after, before)[0])

    def test_bandeja(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)
            row = dict(id='F0', intento=1, base=vigila.brain.sha('HEAD'), tipo='consulta', texto='privado')
            (path/'F0-001.pedido.json').write_text(json.dumps(row))
            self.assertNotIn('privado', str(vigila.inbox(path)))
            reply = path/'F0-001.respuesta.json'
            reply.write_text(json.dumps(dict(row, objetivo=row['base'])))
            self.assertIn('sin validar', vigila.inbox(path)['F0-001'])
            reply.write_text(json.dumps(dict(row, objetivo='b'*40)))
            with self.assertRaises(ValueError):
                vigila.inbox(path)

    def test_fallo_recuperacion(self):
        calls = []
        stop = threading.Event()
        def capture(text):
            calls.append(text)
            if len(calls) == 2:
                stop.set()
        with patch.object(vigila, 'snapshot', side_effect=[ValueError(), OSError(), ({}, {})]):
            vigila.watch(stop, capture, 0)
        self.assertIn('Sin cobertura', calls[0])
        self.assertEqual(calls[1], 'Vigilancia recuperada')


class Sala(unittest.TestCase):
    def test_stdio(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)/'room.db'
            brain_mcp.connect(path).close()
            def invoke(role, name, args):
                req = dict(jsonrpc='2.0', id=3, method='tools/call', params=dict(name=name, arguments=args))
                output = subprocess.check_output([sys.executable, '-I', '-B', brain_mcp.__file__, role, path],
                                                 input=json.dumps(req)+'\n', text=True)
                return json.loads(output)
            self.assertIn('error', invoke('claude', 'enviar', {'texto': 'a'*801}))
            self.assertIn('error', invoke('claude', 'ejecutar', {}))
            for role, peer in [('claude','codex'), ('codex','claude')]:
                invoke(role,'enviar',{'texto':'hola'})
                rows = json.loads(invoke(peer,'leer',{})['result']['content'][0]['text'])
                self.assertEqual(rows[-1][1:], [role,'hola'])

    def test_argumentos(self):
        with patch('shutil.which', return_value='claude'):
            cmd = brain_nativo.command('claude', Path('sala'))
            self.assertTrue(cmd[cmd.index('--mcp-config')+2].startswith('--'))


class Canal(unittest.TestCase):
    def test_historial(self):
        requests = []
        def fake(role, text):
            requests.append((role, text))
            return TEST[len(requests)-1][2]
        demo(fake, lambda *_: None)
        self.assertIn('SUMA 2 Y 3', requests[2][1])
        self.assertIn('RESULTADO 5', requests[4][1])
        self.assertEqual(len(requests), 5)

    def test_parar(self):
        with self.assertRaises(ValueError):
            demo(lambda *_: 'respuesta inesperada', lambda *_: None)

    def test_privacidad(self):
        for role in ['claude', 'codex']:
            requests = []
            def fake(who, prompt):
                requests.append((who, prompt))
                return 'ok'
            conversation(role, '/consulta ejemplo', [('privado', 'x')], fake, lambda *_: None)
            self.assertNotEqual(requests[0][0], role)
            self.assertEqual(requests[1][0], role)
            self.assertNotIn('privado', str(requests))
            self.assertEqual(len(requests), 2)

    def test_denegar(self):
        with Proxy(('127.0.0.1', 0), Tunnel) as proxy:
            worker = threading.Thread(target=proxy.handle_request)
            worker.start()
            with socket.create_connection(proxy.server_address, 3) as sock:
                sock.sendall(b'CONNECT api.anthropic.com.example.org:443 HTTP/1.1\r\n\r\n')
                self.assertIn(b'403', sock.recv(256))
            worker.join(3)
            self.assertEqual((proxy.allowed, proxy.denied), (0, 1))
        self.assertNotIn('\x1b', clean('\x1b[2J'))


if __name__ == '__main__':
    unittest.main()
