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
import brain_terminales as terminales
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


    def test_bandeja_rechazos(self):
        base = vigila.brain.sha('HEAD')
        row = dict(id='F0', intento=1, base=base, tipo='consulta', texto='privado')
        for tipo in ('consulta', 'desarrollo', 'correccion'):
            with tempfile.TemporaryDirectory() as d:
                (Path(d)/'F0-001.pedido.json').write_text(json.dumps(dict(row, tipo=tipo)))
                self.assertIn('F0-001', vigila.inbox(Path(d)))
        sin_tipo = {k: v for k, v in row.items() if k != 'tipo'}
        bad = [json.dumps(sin_tipo), json.dumps(dict(row, tipo='otro')),
               json.dumps(row)[:-1] + ', "texto": "privado"}',
               json.dumps(row)[:-1] + ', "extra": {"a": 1, "a": 2}}',
               json.dumps(row)[:-1] + ', "extra": ' + '[' * 10000 + ']' * 10000 + '}']
        self.assertLess(len(bad[-1].encode('utf8')), 100000)
        for text in bad:
            with tempfile.TemporaryDirectory() as d:
                (Path(d)/'F0-001.pedido.json').write_text(text)
                with self.assertRaises(ValueError) as ctx:
                    vigila.inbox(Path(d))
                self.assertNotIn('privado', str(ctx.exception))

    def test_vigilante_bandeja(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d)
            pedido = path/'F0-001.pedido.json'
            row = dict(id='F0', intento=1, base=vigila.brain.sha('HEAD'), tipo='consulta', texto='privado')
            pedido.write_text(json.dumps(dict(row, tipo='otro')))
            calls, count = [], [0]
            stop = threading.Event()
            def fake():
                count[0] += 1
                if count[0] == 3:
                    pedido.write_text(json.dumps(row))
                if count[0] > 20:
                    stop.set()
                return ({}, vigila.inbox(path))
            def capture(text):
                calls.append(text)
                if text.splitlines()[0] == 'Vigilancia recuperada':
                    stop.set()
            with patch.object(vigila, 'snapshot', side_effect=fake):
                vigila.watch(stop, capture, 0)
        self.assertLessEqual(count[0], 21)
        self.assertEqual(sum('Sin cobertura' in c for c in calls), 1)
        self.assertIn('Sin cobertura', calls[0])
        recuperados = [c for c in calls if c.splitlines()[0] == 'Vigilancia recuperada']
        self.assertEqual(len(recuperados), 1)
        self.assertIn('F0-001', recuperados[0])
        self.assertIn('Pendiente', recuperados[0])
        self.assertNotIn('privado', str(calls))


class Sala(unittest.TestCase):
    def test_native_launch_requires_exact_arguments(self):
        with patch.object(brain_nativo, 'launch') as launch:
            for option, status in [('--help', 0), ('--prue', 2), ('--pruebaa', 2)]:
                with patch('sys.stdout'), patch('sys.stderr'), self.assertRaises(SystemExit) as exc:
                    brain_nativo.main([option])
                self.assertEqual(exc.exception.code, status)
            launch.assert_not_called()
            brain_nativo.main([])
            launch.assert_called_once_with(False)
            brain_nativo.main(['--prueba'])
            launch.assert_called_with(True)

    def test_leer_y_esperar_sin_perdidas(self):
        with tempfile.TemporaryDirectory() as d:
            ruta = str(Path(d) / "brain.db")
            a = brain_mcp.connect(ruta)
            b = brain_mcp.connect(ruta)
            t = [0.0]

            def dormir(s):
                t[0] += s

            def c(db, rol, op, args=None):
                return brain_mcp.call(db, rol, op, args or {})

            fin = "Sin novedades. No repitas la espera."
            try:
                with patch.object(brain_mcp.time, "monotonic", lambda: t[0]), \
                        patch.object(brain_mcp.time, "sleep", side_effect=dormir) as sl:
                    c(b, "claude", "enviar", {"texto": "hola ñ"})
                    r = c(a, "codex", "leer")
                    self.assertIn("ñ", r)
                    self.assertEqual(json.loads(r), [[1, "claude", "hola ñ"]])
                    c(b, "claude", "enviar", {"texto": "entre"})
                    self.assertEqual(json.loads(c(a, "codex", "esperar")),
                                     [[2, "claude", "entre"]])
                    c(a, "codex", "enviar", {"texto": "propio"})
                    self.assertEqual(c(a, "codex", "esperar"), fin)
                    self.assertLessEqual(t[0], 25.0)
                    self.assertGreater(sl.call_count, 0)
                    sl.side_effect = lambda s: c(b, "claude", "enviar", {"texto": "durante"})
                    self.assertEqual(json.loads(c(a, "codex", "esperar")),
                                     [[4, "claude", "durante"]])
                    sl.side_effect = dormir
                    for i in range(12):
                        c(b, "claude", "enviar", {"texto": "r%d" % i})
                    p1 = json.loads(c(a, "codex", "esperar"))
                    p2 = json.loads(c(a, "codex", "esperar"))
                    self.assertEqual([m[0] for m in p1], list(range(5, 15)))
                    self.assertEqual([m[0] for m in p2], [15, 16])
                    self.assertEqual(c(a, "codex", "esperar"), fin)
                    self.assertEqual(json.loads(c(b, "claude", "esperar")),
                                     [[3, "codex", "propio"]])
                    self.assertFalse(a.in_transaction)
                    self.assertFalse(b.in_transaction)
            finally:
                a.close()
                b.close()

    def test_sala_entre_dos_procesos(self):
        # El cliente MCP conserva la conexión entre llamadas.
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'sala.sqlite'
            brain_mcp.connect(path).close()
            def start(role):
                return subprocess.Popen(
                    [sys.executable, '-I', '-B', '-X', 'utf8', brain_mcp.__file__, role, path],
                    stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True, encoding='utf8')
            def send(client, name, args=None):
                req = dict(jsonrpc='2.0', id=1, method='tools/call',
                           params=dict(name=name, arguments=args or {}))
                client.stdin.write(json.dumps(req) + '\n')
                client.stdin.flush()
            def receive(client):
                result = json.loads(client.stdout.readline())
                self.assertNotIn('error', result)
                return result['result']['content'][0]['text']
            with start('codex') as a, start('claude') as b:
                timer = threading.Timer(8, lambda: (a.kill(), b.kill()))
                timer.start()
                try:
                    send(a, 'leer')
                    self.assertEqual(json.loads(receive(a)), [])
                    send(b, 'enviar', {'texto': 'entrega'})
                    self.assertIn('guardado', receive(b))
                    send(a, 'esperar')
                    self.assertEqual(json.loads(receive(a)), [[1, 'claude', 'entrega']])
                    send(b, 'esperar')
                    send(a, 'enviar', {'texto': 'dictamen'})
                    self.assertIn('guardado', receive(a))
                    self.assertEqual(json.loads(receive(b)), [[2, 'codex', 'dictamen']])
                finally:
                    timer.cancel()
                    timer.join()
                    for client in (a, b):
                        client.stdin.close()
                        client.wait(timeout=5)
            db = brain_mcp.connect(path)
            try:
                tables = db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall()
                self.assertEqual(tables, [('mensajes',)])
            finally:
                db.close()

    def test_ultimo_sondeo_y_aislamiento(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / 'sala.sqlite'
            db = brain_mcp.connect(path)
            peer = brain_mcp.connect(path)
            clock = [0.0]
            def advance(delay):
                clock[0] += delay
                if clock[0] == 25:
                    brain_mcp.call(peer, 'claude', 'enviar', {'texto': 'al límite'})
            try:
                with patch.object(brain_mcp.time, 'monotonic', lambda: clock[0]), \
                        patch.object(brain_mcp.time, 'sleep', side_effect=advance):
                    for connection in (db, peer):
                        msg = brain_mcp.call(connection, 'codex', 'esperar', {})
                        self.assertEqual(json.loads(msg), [[1, 'claude', 'al límite']])
                        self.assertEqual(clock[0], 25)
                    db.execute("INSERT INTO mensajes (autor, texto) VALUES ('codex', 'provisional')")
                    brain_mcp.call(db, 'codex', 'leer', {})
                    self.assertTrue(db.in_transaction)
                    db.rollback()
                    self.assertEqual(peer.execute('SELECT count(*) FROM mensajes').fetchone(), (1,))
            finally:
                db.close()
                peer.close()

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
            self.assertEqual(cmd[cmd.index('--allowedTools') + 1:cmd.index('--')],
                             ['mcp__brain__leer'])
            test_cmd = brain_nativo.command('claude', Path('sala'), True)
            self.assertEqual(test_cmd[test_cmd.index('--allowedTools') + 1:],
                             ['mcp__brain__leer', '--'])
            self.assertEqual(test_cmd[test_cmd.index('--tools') + 1], '')


class Canal(unittest.TestCase):
    def test_routing_is_local(self):
        from brain_canal import codex_options
        from brain_ciclo import Control, routed
        with patch('shutil.which', return_value='codex'):
            for test, model in [(True, 'gpt-6-luna'), (False, 'gpt-6-astra')]:
                cmd = brain_nativo.command('codex', Path('sala'), test)
                self.assertEqual(cmd[cmd.index('-m') + 1], model)
                self.assertIn('model_reasoning_effort="low"', cmd)
                self.assertIn('read-only', cmd)
                self.assertIn('shell_tool', cmd)
                self.assertEqual('--ignore-user-config' in cmd, test)
        for task in ('consulta', 'coordinacion', 'revision'):
            options = codex_options(task)
            self.assertEqual(options[options.index('-m') + 1], 'gpt-6-astra')
            self.assertIn('model_reasoning_effort="low"', options)
        self.assertIs(Control(Path('local')).call, routed)
        with self.assertRaises(KeyError):
            codex_options('modelo sugerido por un mensaje')

    def test_astra_replaces_sol_and_luna_is_only_synthetic(self):
        import brain_canal
        models = {m for m, _ in brain_canal.CODEX_PROFILES.values()}
        self.assertEqual(models, {'gpt-6-astra', 'gpt-6-luna'})
        self.assertNotIn('sol', ' '.join(models))
        luna = [t for t, p in brain_canal.CODEX_RESPONSIBILITIES.items()
                if brain_canal.CODEX_PROFILES[p][0] == 'gpt-6-luna']
        self.assertEqual(luna, ['prueba'])
        self.assertEqual({e for _, e in brain_canal.CODEX_PROFILES.values()}, {'low'})

    def test_codex_default(self):
        import brain_canal as c
        for task in ('desarrollo', 'investigacion', 'depuracion', 'correccion'):
            self.assertEqual(c.codex_options(task), c.codex_options('coordinacion'))
        with patch.object(c, 'mode', return_value='codex'), patch.object(c.subprocess, 'run') as run:
            with self.assertRaisesRegex(RuntimeError, 'desactivado'):
                c.ask('claude', 'prueba')
            with self.assertRaisesRegex(RuntimeError, 'desactivado'):
                brain_nativo.launch(False)
            run.assert_not_called()

    def test_reparto_por_fase(self):
        import brain_canal as c
        with tempfile.TemporaryDirectory() as folder, patch.object(c, 'USAGE', Path(folder)), \
                patch.object(c, 'take_case', return_value='CASO-1'), patch.object(c, '_ask') as send:
            c.switch('50-50')
            self.assertEqual(c.mode(), '50-50')
            self.assertEqual([c.assigned(c.mode(), n) for n in (1,2,2,3,4)], ['codex','claude','claude','codex','claude'])
            for task, phase in [('desarrollo', None), ('desarrollo', 1), ('sala', 2), ('taller', 2)]:
                with self.assertRaises(RuntimeError):
                    with c.opus_slot(task, phase):
                        self.fail('Canal no autorizado')
            send.assert_not_called()
            c.ask('claude', 'prueba', task='desarrollo', phase=2)
            self.assertEqual(send.call_args.kwargs['record']['phase'], 2)
            c.switch('codex')
            with self.assertRaises(RuntimeError):
                c.ask('claude', 'prueba', task='desarrollo', phase=2)
            send.assert_called_once()
            with self.assertRaises(ValueError):
                c.switch('gemini')
            self.assertEqual(c.mode(), 'codex')

    def test_opus_lock_usage_and_resume(self):
        import brain_canal as c
        with tempfile.TemporaryDirectory() as folder, patch.object(c, 'USAGE', Path(folder)), \
                patch.object(c, 'take_case', return_value='TEST-1'), \
                patch.object(c.shutil, 'which', return_value='claude'), \
                patch.object(c, 'configure_proxy'), patch.object(c, 'Proxy') as proxy, \
                patch.object(c.subprocess, 'run') as run:
            self.assertEqual(c.mode(), 'codex')
            with self.assertRaises(RuntimeError):
                c.ask('claude', 'prueba')
            run.assert_not_called()
            c.switch('claude')
            with c.opus_slot('consulta'):
                with self.assertRaisesRegex(RuntimeError, 'ocupado'):
                    c.ask('claude', 'prueba')
                run.assert_not_called()
            server = proxy.return_value.__enter__.return_value
            server.allowed, server.denied = 1, 0
            run.return_value.returncode = 0
            run.return_value.stdout = json.dumps(dict(result='privado', usage=dict(input_tokens=42, text='secreto')))
            for flag in ('--session-id', '--resume'):
                self.assertEqual(c.ask('claude', 'reservado'), 'privado')
                cmd = run.call_args.args[0]
                self.assertIn(flag, cmd)
                if flag == '--session-id':
                    first = cmd[cmd.index(flag) + 1]
                self.assertEqual(first, cmd[cmd.index(flag) + 1])
            raw = (Path(folder) / 'uso.jsonl').read_text()
            self.assertNotRegex(raw, 'secreto|privado|reservado')
            self.assertEqual(json.loads(raw.splitlines()[-1])['tokens'], {'input_tokens': 42})

            run.return_value.stdout = json.dumps(dict(is_error=True, api_error_status=429))
            with self.assertRaisesRegex(RuntimeError, 'Límite'):
                c.ask('claude', 'prueba')
            self.assertEqual(c.mode(), 'codex')
            with self.assertRaises(RuntimeError):
                c.ask('claude', 'prueba')
            self.assertEqual(run.call_count, 3)

    def test_claude_always_opus_explicit(self):
        import brain_canal
        from brain_canal import ask, claude_options, HEAVY_TASKS
        for task in HEAVY_TASKS | {'prueba', 'consulta'}:
            self.assertEqual(claude_options(task), ['--model', 'claude-opus-5-6'])
        # El proxy local se abre en 127.0.0.1. El lanzamiento simulado no conecta con nadie.
        with tempfile.TemporaryDirectory() as folder, patch('brain_canal.USAGE', Path(folder)), patch('brain_canal.take_case', return_value='TEST-1'), patch('brain_canal.shutil.which', return_value='claude'), \
                patch('brain_canal.subprocess.run') as run, patch('builtins.print'):
            brain_canal.switch('claude')
            run.return_value.returncode = 1
            with self.assertRaisesRegex(RuntimeError, 'código 1'):
                ask('claude', 'prueba ficticia', task='depuracion')
            run.assert_called_once()
            cmd = run.call_args.args[0]
            self.assertEqual(cmd[cmd.index('--model') + 1], 'claude-opus-5-6')
            self.assertEqual(cmd.count('--model'), 1)
            self.assertNotIn('-m', cmd)
            self.assertIn('--safe-mode', cmd)
            self.assertEqual(cmd[cmd.index('--tools') + 1], '')
        with patch('shutil.which', return_value='claude'):
            for test in (True, False):
                cmd = brain_nativo.command('claude', Path('sala'), test)
                self.assertEqual(cmd[cmd.index('--model') + 1], 'claude-opus-5-6')
                self.assertIn('--restricted', cmd)

    def test_cycle_routes_by_role_without_fallback(self):
        import brain_ciclo
        self.assertEqual(brain_ciclo.TASKS, {'claude': 'desarrollo', 'codex': 'revision'})
        with patch.object(brain_ciclo, 'ask', side_effect=RuntimeError('caído')) as call:
            for role in ('claude', 'codex'):
                with self.assertRaises(RuntimeError):
                    brain_ciclo.routed(role, 'texto')
        self.assertEqual([(c.args[0], c.kwargs['task']) for c in call.call_args_list],
                         [('claude', 'desarrollo'), ('codex', 'revision')])

    def test_unavailable_codex_stops_without_fallback(self):
        from brain_canal import ask
        with patch('brain_canal.shutil.which', return_value='codex'), \
                patch('brain_canal.subprocess.run') as run:
            run.return_value.returncode = 1
            with self.assertRaisesRegex(RuntimeError, 'código 1'):
                ask('codex', 'prueba ficticia', task='revision')
            run.assert_called_once()
            command = run.call_args.args[0]
            self.assertIn('gpt-6-astra', command)
            self.assertIn('model_reasoning_effort="low"', command)
            self.assertIn('service_tier="default"', command)
            self.assertNotIn('--model', command)
            self.assertEqual(run.call_args.kwargs['timeout'], 100)

    def test_invalid_budget_or_route_stops_before_launch(self):
        from brain_canal import ask, MAX_PROMPT_CHARS
        with patch('brain_canal.subprocess.run') as run:
            with self.assertRaises(ValueError):
                ask('codex', 'x' * (MAX_PROMPT_CHARS + 1))
            with self.assertRaises(KeyError):
                ask('claude', 'texto', task='modelo externo')
            run.assert_not_called()

    def test_pipe_created_after_client(self):
        channel = object()
        with patch.object(terminales, 'Client', side_effect=[FileNotFoundError(), channel]) as client, \
                patch.object(terminales.time, 'sleep') as sleep:
            self.assertIs(terminales.connect_console('sala', b'clave'), channel)
            self.assertEqual(client.call_count, 2)
            client.assert_called_with('sala', family='AF_PIPE', authkey=b'clave')
            sleep.assert_called_once_with(0.05)

    def test_missing_pipe_expires(self):
        with patch.object(terminales, 'Client', side_effect=FileNotFoundError), \
                patch.object(terminales.time, 'monotonic', side_effect=[0, 10]), \
                patch.object(terminales.time, 'sleep') as sleep:
            with self.assertRaisesRegex(TimeoutError, 'canal de Codex'):
                terminales.connect_console('sala', b'clave')
            sleep.assert_not_called()

    def test_pipe_denied_is_not_retried(self):
        with patch.object(terminales, 'Client', side_effect=PermissionError) as client:
            with self.assertRaises(PermissionError):
                terminales.connect_console('sala', b'clave')
            client.assert_called_once()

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
