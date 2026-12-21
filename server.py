from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
import json
import os
import re
from urllib.parse import parse_qs, unquote, urlsplit

from message_store import (
    MessageStore,
    NotFoundError,
    PermissionDeniedError,
    ValidationError,
)


MAX_REQUEST_BYTES = 16 * 1024
MESSAGE_ROUTE = re.compile(r"^/api/messages/([a-f0-9]{32})(/helpful)?$")


class CampusRequestHandler(SimpleHTTPRequestHandler):
    server_version = "CampusWayfinding/1.0"

    def end_headers(self):
        self.send_header("Cache-Control", "no-store, no-cache, must-revalidate, max-age=0")
        self.send_header("Pragma", "no-cache")
        self.send_header("Expires", "0")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def _send_json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def _send_api_error(self, status, message):
        self._send_json(status, {"error": message})

    def _client_id(self):
        return self.headers.get("X-Client-Id")

    def _read_json(self):
        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError as error:
            raise ValidationError("请求长度不正确") from error
        if length <= 0:
            raise ValidationError("请求内容不能为空")
        if length > MAX_REQUEST_BYTES:
            raise ValidationError("请求内容过长")
        try:
            return json.loads(self.rfile.read(length).decode("utf-8"))
        except (UnicodeDecodeError, json.JSONDecodeError) as error:
            raise ValidationError("请求内容不是有效的 JSON") from error

    def _handle_api_error(self, error):
        if isinstance(error, ValidationError):
            self._send_api_error(400, str(error))
        elif isinstance(error, PermissionDeniedError):
            self._send_api_error(403, str(error))
        elif isinstance(error, NotFoundError):
            self._send_api_error(404, str(error))
        else:
            self.log_error("API error: %r", error)
            self._send_api_error(500, "服务器暂时无法处理请求")

    def send_head(self):
        path = unquote(urlsplit(self.path).path).replace("\\", "/")
        parts = [part.lower().rstrip(". ") for part in path.split("/") if part]
        if "var" in parts:
            self.send_error(404, "File not found")
            return None
        return super().send_head()

    def do_GET(self):
        parsed = urlsplit(self.path)
        if parsed.path != "/api/messages":
            super().do_GET()
            return

        try:
            query = parse_qs(parsed.query)
            scope = query.get("scope", ["campus"])[0]
            building_id = query.get("building", [None])[0]
            raw_floor = query.get("floor", [None])[0]
            floor = None
            if raw_floor is not None:
                try:
                    floor = int(raw_floor)
                except ValueError as error:
                    raise ValidationError("楼层参数不正确") from error
            result = self.server.message_store.list_messages(
                scope=scope,
                building_id=building_id,
                floor=floor,
                client_id=self._client_id(),
            )
            self._send_json(200, result)
        except Exception as error:
            self._handle_api_error(error)

    def do_POST(self):
        path = urlsplit(self.path).path
        try:
            if path == "/api/messages":
                payload = self._read_json()
                result = self.server.message_store.create_message(payload, self._client_id())
                self._send_json(201, result)
                return

            match = MESSAGE_ROUTE.fullmatch(path)
            if match and match.group(2) == "/helpful":
                result = self.server.message_store.mark_helpful(match.group(1), self._client_id())
                self._send_json(200, result)
                return

            self._send_api_error(404, "接口不存在")
        except Exception as error:
            self._handle_api_error(error)

    def do_DELETE(self):
        path = urlsplit(self.path).path
        match = MESSAGE_ROUTE.fullmatch(path)
        if not match or match.group(2):
            self._send_api_error(404, "接口不存在")
            return
        try:
            result = self.server.message_store.delete_message(match.group(1), self._client_id())
            self._send_json(200, result)
        except Exception as error:
            self._handle_api_error(error)


if __name__ == "__main__":
    root = os.path.dirname(os.path.abspath(__file__))
    os.chdir(root)
    store = MessageStore(os.environ.get("CAMPUS_MESSAGES_DB"))
    host = os.environ.get("HOST", "127.0.0.1")
    port = int(os.environ.get("PORT", "8080"))
    server = ThreadingHTTPServer((host, port), CampusRequestHandler)
    server.message_store = store
    display_host = "localhost" if host in ("127.0.0.1", "0.0.0.0") else host
    print(f"Serving {root} at http://{display_host}:{port}")
    if host == "0.0.0.0":
        print("LAN access enabled: other devices can use this computer's network address.")
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.")
    finally:
        server.server_close()
