from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
import hashlib
import json
import math
from pathlib import Path
import re
import sqlite3
import uuid


BASE_DIR = Path(__file__).resolve().parent
DEFAULT_DB_PATH = BASE_DIR / "var" / "messages.sqlite3"
DATA_PATH = BASE_DIR / "data" / "chongli.json"

MESSAGE_CATEGORIES = ("通行提醒", "开放时间", "找路经验", "校园生活")
ALLOWED_EXPIRY_DAYS = (1, 7, 30)
CLIENT_ID_PATTERN = re.compile(r"^[A-Za-z0-9_-]{16,80}$")

NICKNAME_ADJECTIVES = ("早八", "热心", "认真", "慢行", "晴天", "靠窗", "迷路", "准点")
NICKNAME_NOUNS = ("栗子", "银杏", "松果", "小鹿", "白鸽", "向导", "书签", "蒲公英")


class MessageError(Exception):
    """Base error for message operations."""


class ValidationError(MessageError):
    pass


class NotFoundError(MessageError):
    pass


class PermissionDeniedError(MessageError):
    pass


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


def to_iso(value: datetime) -> str:
    return value.astimezone(timezone.utc).replace(microsecond=0).strftime("%Y-%m-%dT%H:%M:%SZ")


def hash_client(client_id: str) -> str:
    return hashlib.sha256(client_id.encode("utf-8")).hexdigest()


def require_client_id(client_id: object) -> str:
    if not isinstance(client_id, str) or not CLIENT_ID_PATTERN.fullmatch(client_id):
        raise ValidationError("缺少有效的访客标识")
    return client_id


def nickname_for(client_id: str) -> str:
    digest = hashlib.sha256(f"nickname:{client_id}".encode("utf-8")).digest()
    adjective = NICKNAME_ADJECTIVES[digest[0] % len(NICKNAME_ADJECTIVES)]
    noun = NICKNAME_NOUNS[digest[1] % len(NICKNAME_NOUNS)]
    number = 100 + int.from_bytes(digest[2:4], "big") % 900
    return f"{adjective}{noun}{number}"


def normalized_coordinate(value: object, field: str) -> float:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        raise ValidationError(f"{field} 必须是数字")
    number = float(value)
    if not math.isfinite(number) or not 0 <= number <= 1:
        raise ValidationError(f"{field} 超出地图范围")
    return round(number, 6)


class MessageStore:
    def __init__(self, db_path: str | Path | None = None, clock=utc_now):
        self.db_path = Path(db_path) if db_path else DEFAULT_DB_PATH
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._clock = clock
        self.building = self._load_building()
        self.floors = {int(floor["level"]): floor for floor in self.building["floors"]}
        self._initialize()

    @staticmethod
    def _load_building() -> dict:
        with DATA_PATH.open("r", encoding="utf-8") as source:
            return json.load(source)

    @contextmanager
    def _connect(self) -> Iterator[sqlite3.Connection]:
        connection = sqlite3.connect(self.db_path, timeout=10)
        connection.row_factory = sqlite3.Row
        connection.execute("PRAGMA foreign_keys = ON")
        try:
            yield connection
            connection.commit()
        except BaseException:
            connection.rollback()
            raise
        finally:
            connection.close()

    def _initialize(self) -> None:
        with self._connect() as connection:
            connection.execute("PRAGMA journal_mode = WAL")
            connection.executescript(
                """
                CREATE TABLE IF NOT EXISTS messages (
                    id TEXT PRIMARY KEY,
                    scope TEXT NOT NULL CHECK (scope IN ('campus', 'floor')),
                    building_id TEXT,
                    floor INTEGER,
                    room_id TEXT,
                    room_number TEXT,
                    location_label TEXT NOT NULL,
                    x REAL NOT NULL,
                    y REAL NOT NULL,
                    category TEXT NOT NULL,
                    content TEXT NOT NULL,
                    nickname TEXT NOT NULL,
                    creator_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    expires_at TEXT
                );

                CREATE INDEX IF NOT EXISTS messages_scope_lookup
                    ON messages (scope, building_id, floor, created_at);
                CREATE INDEX IF NOT EXISTS messages_expiry_lookup
                    ON messages (expires_at);

                CREATE TABLE IF NOT EXISTS helpful_marks (
                    message_id TEXT NOT NULL REFERENCES messages(id) ON DELETE CASCADE,
                    client_hash TEXT NOT NULL,
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (message_id, client_hash)
                );
                """
            )

    def _message_query(self) -> str:
        return """
            SELECT
                m.*,
                (
                    SELECT COUNT(*) FROM helpful_marks h
                    WHERE h.message_id = m.id
                ) AS helpful_count,
                EXISTS(
                    SELECT 1 FROM helpful_marks h
                    WHERE h.message_id = m.id AND h.client_hash = ?
                ) AS is_helpful
            FROM messages m
        """

    @staticmethod
    def _serialize(row: sqlite3.Row, viewer_hash: str | None) -> dict:
        return {
            "id": row["id"],
            "scope": row["scope"],
            "buildingId": row["building_id"],
            "floor": row["floor"],
            "roomId": row["room_id"],
            "roomNumber": row["room_number"],
            "locationLabel": row["location_label"],
            "x": row["x"],
            "y": row["y"],
            "category": row["category"],
            "content": row["content"],
            "nickname": row["nickname"],
            "createdAt": row["created_at"],
            "expiresAt": row["expires_at"],
            "helpfulCount": int(row["helpful_count"]),
            "isHelpful": bool(row["is_helpful"]),
            "isOwner": bool(viewer_hash and row["creator_hash"] == viewer_hash),
        }

    def _fetch_message(
        self,
        connection: sqlite3.Connection,
        message_id: str,
        viewer_hash: str | None,
    ):
        return connection.execute(
            f"{self._message_query()} WHERE m.id = ?",
            (viewer_hash or "", message_id),
        ).fetchone()

    def _building_counts(self, connection: sqlite3.Connection, now: str) -> dict:
        rows = connection.execute(
            """
            SELECT building_id, floor, COUNT(*) AS message_count
            FROM messages
            WHERE building_id IS NOT NULL
              AND (expires_at IS NULL OR expires_at > ?)
            GROUP BY building_id, floor
            ORDER BY building_id, floor
            """,
            (now,),
        ).fetchall()
        counts: dict[str, dict] = {}
        for row in rows:
            building = counts.setdefault(row["building_id"], {"total": 0, "floors": {}})
            count = int(row["message_count"])
            building["total"] += count
            building["floors"][str(row["floor"])] = count
        return counts

    def list_messages(
        self,
        scope: str = "campus",
        building_id: str | None = None,
        floor: int | None = None,
        client_id: str | None = None,
    ) -> dict:
        if scope not in ("campus", "floor"):
            raise ValidationError("scope 只能是 campus 或 floor")
        if client_id is not None:
            client_id = require_client_id(client_id)
        viewer_hash = hash_client(client_id) if client_id else None
        now = to_iso(self._clock())

        parameters: list[object] = [viewer_hash or ""]
        if scope == "campus":
            location_filter = "m.scope = 'campus'"
        else:
            if building_id != self.building["id"]:
                raise ValidationError("未找到对应楼栋")
            if isinstance(floor, bool) or not isinstance(floor, int) or floor not in self.floors:
                raise ValidationError("未找到对应楼层")
            location_filter = "m.scope = 'floor' AND m.building_id = ? AND m.floor = ?"
            parameters.extend((building_id, floor))
        parameters.append(now)

        with self._connect() as connection:
            rows = connection.execute(
                f"""
                {self._message_query()}
                WHERE {location_filter}
                  AND (m.expires_at IS NULL OR m.expires_at > ?)
                ORDER BY m.created_at DESC, m.id DESC
                """,
                parameters,
            ).fetchall()
            counts = self._building_counts(connection, now)

        return {
            "items": [self._serialize(row, viewer_hash) for row in rows],
            "buildingCounts": counts,
        }

    def create_message(self, payload: object, client_id: object) -> dict:
        client_id = require_client_id(client_id)
        if not isinstance(payload, dict):
            raise ValidationError("请求内容格式不正确")

        scope = payload.get("scope")
        if scope not in ("campus", "floor"):
            raise ValidationError("留言位置类型不正确")

        content = payload.get("content")
        if not isinstance(content, str):
            raise ValidationError("请输入留言内容")
        content = content.strip()
        if not content:
            raise ValidationError("请输入留言内容")
        if len(content) > 80:
            raise ValidationError("留言最多 80 个字")
        if any(ord(character) < 32 and character not in "\n\t" for character in content):
            raise ValidationError("留言包含无法显示的字符")

        category = payload.get("category")
        if category not in MESSAGE_CATEGORIES:
            raise ValidationError("请选择留言类型")

        expiry_days = payload.get("expiresInDays")
        if expiry_days is not None:
            if isinstance(expiry_days, bool) or expiry_days not in ALLOWED_EXPIRY_DAYS:
                raise ValidationError("有效期选项不正确")

        x = normalized_coordinate(payload.get("x"), "x")
        y = normalized_coordinate(payload.get("y"), "y")

        building_id = None
        floor_level = None
        room_id = None
        room_number = None
        if scope == "campus":
            location_label = "校园地图 · 选点"
        else:
            building_id = payload.get("buildingId")
            if building_id != self.building["id"]:
                raise ValidationError("未找到对应楼栋")
            floor_level = payload.get("floor")
            if isinstance(floor_level, bool) or not isinstance(floor_level, int):
                raise ValidationError("楼层信息不正确")
            floor_data = self.floors.get(floor_level)
            if not floor_data:
                raise ValidationError("未找到对应楼层")

            room_id = payload.get("roomId")
            if room_id is not None:
                if not isinstance(room_id, str):
                    raise ValidationError("房间信息不正确")
                room = next((item for item in floor_data["rooms"] if item["id"] == room_id), None)
                if not room:
                    raise ValidationError("未找到对应房间")
                room_number = room["number"]
                location_label = f"{floor_data['label']} · {room_number}"
            else:
                location_label = f"{floor_data['label']} · 地图选点"

        now = self._clock()
        created_at = to_iso(now)
        expires_at = to_iso(now + timedelta(days=expiry_days)) if expiry_days else None
        message_id = uuid.uuid4().hex
        client_hash = hash_client(client_id)

        with self._connect() as connection:
            connection.execute(
                """
                INSERT INTO messages (
                    id, scope, building_id, floor, room_id, room_number,
                    location_label, x, y, category, content, nickname,
                    creator_hash, created_at, expires_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    message_id,
                    scope,
                    building_id,
                    floor_level,
                    room_id,
                    room_number,
                    location_label,
                    x,
                    y,
                    category,
                    content,
                    nickname_for(client_id),
                    client_hash,
                    created_at,
                    expires_at,
                ),
            )
            row = self._fetch_message(connection, message_id, client_hash)
        return self._serialize(row, client_hash)

    def mark_helpful(self, message_id: str, client_id: object) -> dict:
        client_id = require_client_id(client_id)
        client_hash = hash_client(client_id)
        now = to_iso(self._clock())

        with self._connect() as connection:
            row = connection.execute(
                "SELECT id, expires_at FROM messages WHERE id = ?",
                (message_id,),
            ).fetchone()
            if not row or (row["expires_at"] and row["expires_at"] <= now):
                raise NotFoundError("留言不存在或已过期")
            connection.execute(
                """
                INSERT OR IGNORE INTO helpful_marks (message_id, client_hash, created_at)
                VALUES (?, ?, ?)
                """,
                (message_id, client_hash, now),
            )
            count = connection.execute(
                "SELECT COUNT(*) FROM helpful_marks WHERE message_id = ?",
                (message_id,),
            ).fetchone()[0]

        return {"id": message_id, "helpfulCount": int(count), "isHelpful": True}

    def delete_message(self, message_id: str, client_id: object) -> dict:
        client_id = require_client_id(client_id)
        client_hash = hash_client(client_id)

        with self._connect() as connection:
            row = connection.execute(
                "SELECT creator_hash FROM messages WHERE id = ?",
                (message_id,),
            ).fetchone()
            if not row:
                raise NotFoundError("留言不存在")
            if row["creator_hash"] != client_hash:
                raise PermissionDeniedError("只能删除自己发布的留言")
            connection.execute("DELETE FROM messages WHERE id = ?", (message_id,))

        return {"id": message_id, "deleted": True}
