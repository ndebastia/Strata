"""The accept loop goes on when a request's thread cannot start (serve/server_parts/http_api.py: Server.process_request)."""
import _thread
import threading
import unittest
import urllib.request
from http.server import BaseHTTPRequestHandler
from unittest import mock

from serve.server_parts.http_api import Server


class Hello(BaseHTTPRequestHandler):
    def do_GET(self):
        self.send_response(200)
        self.end_headers()
        self.wfile.write(b"ok")

    def log_message(self, *_args):
        pass


class NoThread(unittest.TestCase):
    def setUp(self):
        self.httpd = Server(("127.0.0.1", 0), Hello)
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()
        self.addCleanup(self.httpd.server_close)
        self.addCleanup(self.httpd.shutdown)
        self.url = f"http://127.0.0.1:{self.httpd.server_port}/"

    def one_lost(self, fails):
        start, left = _thread.start_new_thread, [1]

        def starting(function, args, *rest):
            if "process_request_thread" not in repr(function) or not left:
                return start(function, args, *rest)
            left.clear()
            return fails(args[0])

        with mock.patch.object(_thread, "start_new_thread", starting):
            with self.assertRaises(OSError):
                urllib.request.urlopen(self.url, timeout=5)
            with urllib.request.urlopen(self.url, timeout=5) as answer:
                self.assertEqual(answer.read(), b"ok")

    def test_no_room_for_a_thread(self):
        def refused(_request):
            raise RuntimeError("can't start new thread")
        self.one_lost(refused)

    def test_a_thread_that_died_before_it_began(self):
        self.one_lost(lambda request: request.close())


if __name__ == "__main__":
    unittest.main()
