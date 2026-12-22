"""Pruebas del túnel con sockets simulados, sin red ni credenciales."""
import io
from pathlib import Path
import sys
from types import SimpleNamespace
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(Path(__file__).resolve().parent))
import brain_canal as c


class ProxyTests(unittest.TestCase):
    def handle(self, request):
        handler = object.__new__(c.Tunnel)
        handler.connection = Mock()
        handler.rfile = io.BytesIO(request + b'\r\n\r\n')
        handler.wfile = io.BytesIO()
        handler.server = SimpleNamespace(allowed=0, denied=0)
        with patch.object(c.socket, 'create_connection') as connect, \
                patch.object(c.select, 'select', return_value=([], [], [])), \
                patch('builtins.print'):
            handler.handle()
        return handler, connect

    def test_exact_official_hosts_route_to_the_selected_host(self):
        for host in ('api.anthropic.com', 'platform.claude.com'):
            with self.subTest(host=host):
                handler, connect = self.handle(f'CONNECT {host}:443 HTTP/1.1'.encode())
                connect.assert_called_once_with((host, 443), 12)
                self.assertIn(b'200', handler.wfile.getvalue())
                self.assertEqual((handler.server.allowed, handler.server.denied), (1, 0))

    def test_other_destinations_ports_and_methods_never_connect(self):
        for request in (
            b'CONNECT platform.claude.com.example.org:443 HTTP/1.1',
            b'CONNECT api.anthropic.com.example.org:443 HTTP/1.1',
            b'CONNECT sub.platform.claude.com:443 HTTP/1.1',
            b'CONNECT platform.claude.com:80 HTTP/1.1',
            b'CONNECT 127.0.0.1:443 HTTP/1.1',
            b'CONNECT example.org:443 HTTP/1.1',
            b'GET platform.claude.com:443 HTTP/1.1',
            b'CONNECT platform.claude.com:443 NOHTTP',
            b'CONNECT', b'',
        ):
            with self.subTest(request=request):
                handler, connect = self.handle(request)
                connect.assert_not_called()
                self.assertIn(b'403', handler.wfile.getvalue())
                self.assertEqual((handler.server.allowed, handler.server.denied), (0, 1))


if __name__ == '__main__':
    unittest.main()
