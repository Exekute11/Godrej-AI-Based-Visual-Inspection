import json
import sqlite3
import threading


class MotorDatabase:
    def __init__(self, database_path):
        self.database_path = database_path
        self._lock = threading.Lock()
        self.initialize()

    def _connect(self):
        connection = sqlite3.connect(
            self.database_path,
            timeout=10,
        )

        connection.row_factory = sqlite3.Row
        return connection

    def initialize(self):
        with self._lock:
            with self._connect() as connection:
                connection.execute(
                    """
                    CREATE TABLE IF NOT EXISTS motor_inspections (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        barcode TEXT NOT NULL,

                        status TEXT NOT NULL,
                        overall_result TEXT NOT NULL,

                        front_detected INTEGER,
                        front_reference INTEGER,
                        front_result TEXT,
                        front_timestamp TEXT,

                        end_detected INTEGER,
                        end_reference INTEGER,
                        end_result TEXT,
                        end_timestamp TEXT,

                        started_at TEXT NOT NULL,
                        completed_at TEXT,

                        full_record_json TEXT NOT NULL
                    )
                    """
                )

                connection.execute(
                    """
                    CREATE INDEX IF NOT EXISTS
                    idx_motor_inspections_barcode
                    ON motor_inspections(barcode)
                    """
                )

                connection.execute(
                    """
                    CREATE INDEX IF NOT EXISTS
                    idx_motor_inspections_completed_at
                    ON motor_inspections(completed_at)
                    """
                )

                connection.commit()

    def save_completed_motor(self, motor):
        if not motor:
            return {
                "ok": False,
                "message": "Motor record is empty.",
            }

        if motor.get("status") != "COMPLETED":
            return {
                "ok": False,
                "message": (
                    "Only completed motor records can be saved."
                ),
            }

        front = motor.get("front", {})
        end = motor.get("end", {})

        with self._lock:
            with self._connect() as connection:
                cursor = connection.execute(
                    """
                    INSERT INTO motor_inspections (
                        barcode,
                        status,
                        overall_result,

                        front_detected,
                        front_reference,
                        front_result,
                        front_timestamp,

                        end_detected,
                        end_reference,
                        end_result,
                        end_timestamp,

                        started_at,
                        completed_at,
                        full_record_json
                    )
                    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                    """,
                    (
                        motor.get("barcode"),
                        motor.get("status"),
                        motor.get("overall_result"),

                        front.get("detected"),
                        front.get("reference"),
                        front.get("result"),
                        front.get("timestamp"),

                        end.get("detected"),
                        end.get("reference"),
                        end.get("result"),
                        end.get("timestamp"),

                        motor.get("started_at"),
                        motor.get("completed_at"),
                        json.dumps(motor),
                    ),
                )

                connection.commit()

                return {
                    "ok": True,
                    "message": "Motor record saved.",
                    "record_id": cursor.lastrowid,
                }

    def get_by_barcode(self, barcode):
        barcode = str(barcode or "").strip()

        with self._lock:
            with self._connect() as connection:
                rows = connection.execute(
                    """
                    SELECT *
                    FROM motor_inspections
                    WHERE barcode = ?
                    ORDER BY id DESC
                    """,
                    (barcode,),
                ).fetchall()

        return [dict(row) for row in rows]

    def get_recent(self, limit=100):
        limit = max(1, min(int(limit), 500))

        with self._lock:
            with self._connect() as connection:
                rows = connection.execute(
                    """
                    SELECT *
                    FROM motor_inspections
                    ORDER BY id DESC
                    LIMIT ?
                    """,
                    (limit,),
                ).fetchall()

        return [dict(row) for row in rows]
    def get_summary(self):
        with self._lock:
            with self._connect() as connection:
                row = connection.execute(
                    """
                    SELECT
                        COUNT(*) AS completed_motors,
                        SUM(
                            CASE
                                WHEN overall_result = 'PASS'
                                THEN 1
                                ELSE 0
                            END
                        ) AS passed_motors,
                        SUM(
                            CASE
                                WHEN overall_result = 'FAIL'
                                THEN 1
                                ELSE 0
                            END
                        ) AS failed_motors
                    FROM motor_inspections
                    WHERE status = 'COMPLETED'
                    """
                ).fetchone()

        completed = int(
            row["completed_motors"] or 0
        )

        passed = int(
            row["passed_motors"] or 0
        )

        failed = int(
            row["failed_motors"] or 0
        )

        pass_rate = (
            round((passed / completed) * 100, 1)
            if completed > 0
            else 0.0
        )

        return {
            "completed_motors": completed,
            "passed_motors": passed,
            "failed_motors": failed,
            "pass_rate": pass_rate,
        }