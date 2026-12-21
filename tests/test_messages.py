from datetime import datetime, timedelta, timezone
from pathlib import Path
import sys
import unittest
import uuid


ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))

from message_store import (  # noqa: E402
    MessageStore,
    NotFoundError,
    PermissionDeniedError,
    ValidationError,
)


CLIENT_A = "visitor_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"
CLIENT_B = "visitor_bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"


class MessageStoreTests(unittest.TestCase):
    def setUp(self):
        runtime_dir = ROOT / "var"
        runtime_dir.mkdir(exist_ok=True)
        self.db_path = runtime_dir / f"test_messages_{uuid.uuid4().hex}.sqlite3"
        self.now = [datetime(2026, 12, 21, 2, 0, tzinfo=timezone.utc)]
        self.store = MessageStore(self.db_path, clock=lambda: self.now[0])

    def tearDown(self):
        for suffix in ("", "-wal", "-shm"):
            Path(f"{self.db_path}{suffix}").unlink(missing_ok=True)

    def floor_payload(self, **overrides):
        payload = {
            "scope": "floor",
            "buildingId": "chongli",
            "floor": 2,
            "roomId": "2-209",
            "x": 0.607,
            "y": 0.25,
            "category": "找路经验",
            "content": "去 209 从中间楼梯走更近。",
            "expiresInDays": 7,
        }
        payload.update(overrides)
        return payload

    def test_message_is_shared_and_ownership_is_private(self):
        created = self.store.create_message(self.floor_payload(), CLIENT_A)
        result = self.store.list_messages("floor", "chongli", 2, CLIENT_B)

        self.assertEqual(created["locationLabel"], "2F · 209")
        self.assertTrue(created["isOwner"])
        self.assertEqual(len(result["items"]), 1)
        self.assertFalse(result["items"][0]["isOwner"])
        self.assertNotIn(CLIENT_A, str(result))
        self.assertEqual(result["buildingCounts"]["chongli"], {"total": 1, "floors": {"2": 1}})

    def test_helpful_count_is_unique_per_visitor(self):
        created = self.store.create_message(self.floor_payload(), CLIENT_A)

        first = self.store.mark_helpful(created["id"], CLIENT_B)
        second = self.store.mark_helpful(created["id"], CLIENT_B)
        result = self.store.list_messages("floor", "chongli", 2, CLIENT_B)

        self.assertEqual(first["helpfulCount"], 1)
        self.assertEqual(second["helpfulCount"], 1)
        self.assertTrue(result["items"][0]["isHelpful"])

    def test_only_publisher_can_delete(self):
        created = self.store.create_message(self.floor_payload(), CLIENT_A)

        with self.assertRaises(PermissionDeniedError):
            self.store.delete_message(created["id"], CLIENT_B)

        self.store.delete_message(created["id"], CLIENT_A)
        self.assertEqual(self.store.list_messages("floor", "chongli", 2)["items"], [])
        with self.assertRaises(NotFoundError):
            self.store.delete_message(created["id"], CLIENT_A)

    def test_expired_messages_are_hidden(self):
        created = self.store.create_message(self.floor_payload(expiresInDays=1), CLIENT_A)
        self.assertEqual(len(self.store.list_messages("floor", "chongli", 2)["items"]), 1)

        self.now[0] += timedelta(days=2)

        result = self.store.list_messages("floor", "chongli", 2, CLIENT_A)
        self.assertEqual(result["items"], [])
        self.assertEqual(result["buildingCounts"], {})
        with self.assertRaises(NotFoundError):
            self.store.mark_helpful(created["id"], CLIENT_B)

    def test_invalid_input_is_rejected(self):
        invalid_payloads = [
            self.floor_payload(content=""),
            self.floor_payload(content="字" * 81),
            self.floor_payload(category="其他"),
            self.floor_payload(x=1.4),
            self.floor_payload(floor=99),
            self.floor_payload(roomId="2-999"),
            self.floor_payload(expiresInDays=365),
        ]
        for payload in invalid_payloads:
            with self.subTest(payload=payload):
                with self.assertRaises(ValidationError):
                    self.store.create_message(payload, CLIENT_A)

        with self.assertRaises(ValidationError):
            self.store.create_message(self.floor_payload(), "short")


if __name__ == "__main__":
    unittest.main()
