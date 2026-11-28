import re
import threading
from copy import deepcopy
from datetime import datetime


class BarcodeManager:
    """
    Manages one active motor inspection at a time.

    Workflow:
        1. Scan barcode
        2. Record front-shield inspection
        3. Record end-shield inspection
        4. Complete the motor record
    """

    def __init__(self, minimum_length=4):
        self.minimum_length = minimum_length
        self._lock = threading.Lock()
        self._active_motor = None

    def _now(self):
        return datetime.now().isoformat(
            sep=" ",
            timespec="seconds",
        )

    def _clean_barcode(self, barcode):
        return str(barcode or "").strip()

    def validate_barcode(self, barcode):
        barcode = self._clean_barcode(barcode)

        if len(barcode) < self.minimum_length:
            return False, (
                f"Barcode must contain at least "
                f"{self.minimum_length} characters."
            )

        if len(barcode) > 100:
            return False, (
                "Barcode cannot exceed 100 characters."
            )

        if not re.fullmatch(
            r"[A-Za-z0-9._:/\-]+",
            barcode,
        ):
            return False, (
                "Barcode contains unsupported characters."
            )

        return True, ""

    def start_motor(self, barcode):
        barcode = self._clean_barcode(barcode)
        valid, error = self.validate_barcode(barcode)

        if not valid:
            return {
                "ok": False,
                "message": error,
                "motor": self.get_active_motor(),
            }

        with self._lock:
            if self._active_motor is not None:
                active_barcode = self._active_motor["barcode"]

                if active_barcode == barcode:
                    return {
                        "ok": True,
                        "message": (
                            "This motor is already active."
                        ),
                        "motor": deepcopy(
                            self._active_motor
                        ),
                    }

                return {
                    "ok": False,
                    "message": (
                        f"Motor {active_barcode} is still "
                        "active. Complete or cancel it "
                        "before scanning another barcode."
                    ),
                    "motor": deepcopy(
                        self._active_motor
                    ),
                }

            self._active_motor = {
                "barcode": barcode,
                "status": "WAITING_FOR_FRONT",
                "started_at": self._now(),
                "completed_at": None,
                "front": {
                    "complete": False,
                    "detected": None,
                    "reference": None,
                    "result": "WAITING",
                    "timestamp": None,
                },
                "end": {
                    "complete": False,
                    "detected": None,
                    "reference": None,
                    "result": "WAITING",
                    "timestamp": None,
                },
                "overall_result": "INCOMPLETE",
            }

            return {
                "ok": True,
                "message": (
                    f"Motor {barcode} started."
                ),
                "motor": deepcopy(
                    self._active_motor
                ),
            }

    def get_active_motor(self):
        with self._lock:
            if self._active_motor is None:
                return None

            return deepcopy(self._active_motor)

    def record_manufacturing_date(self, date_value):
        date_value = str(date_value or "").strip()

        try:
            parsed_date = datetime.strptime(
                date_value,
                "%m/%d/%Y",
            )
        except ValueError:
            return {
                "ok": False,
                "message": (
                    "Manufacturing date must use "
                    "MM/DD/YYYY format."
                ),
                "motor": self.get_active_motor(),
            }

        normalized_date = parsed_date.strftime(
            "%m/%d/%Y"
        )

        with self._lock:
            if self._active_motor is None:
                return {
                    "ok": False,
                    "message": (
                        "Scan the motor serial number first."
                    ),
                    "motor": None,
                }

            if (
                self._active_motor["status"]
                != "WAITING_FOR_MFG_DATE"
            ):
                return {
                    "ok": False,
                    "message": (
                        "Manufacturing date is not "
                        "expected at this stage."
                    ),
                    "motor": deepcopy(
                        self._active_motor
                    ),
                }

            self._active_motor[
                "manufacturing_date"
            ] = normalized_date

            self._active_motor[
                "status"
            ] = "WAITING_FOR_FRONT"

            return {
                "ok": True,
                "message": (
                    "Manufacturing date recorded. "
                    "Motor inspection can begin."
                ),
                "motor": deepcopy(
                    self._active_motor
                ),
            }
    def record_inspection(
        self,
        stage,
        detected,
        reference,
        result,
    ):
        stage = str(stage).strip().lower()
        result = str(result).strip().upper()

        if stage not in ("front", "end"):
            return {
                "ok": False,
                "message": (
                    "Inspection stage must be front or end."
                ),
                "motor": self.get_active_motor(),
            }

        if result not in ("PASS", "FAIL"):
            return {
                "ok": False,
                "message": (
                    "Inspection result must be PASS or FAIL."
                ),
                "motor": self.get_active_motor(),
            }

        try:
            detected = int(detected)
            reference = int(reference)
        except (TypeError, ValueError):
            return {
                "ok": False,
                "message": (
                    "Detected and reference values "
                    "must be numbers."
                ),
                "motor": self.get_active_motor(),
            }

        with self._lock:
            if self._active_motor is None:
                return {
                    "ok": False,
                    "message": (
                        "Scan a motor barcode before inspection."
                    ),
                    "motor": None,
                }

            if (
                stage == "end"
                and not self._active_motor[
                    "front"
                ]["complete"]
            ):
                return {
                    "ok": False,
                    "message": (
                        "Complete the front-shield "
                        "inspection first."
                    ),
                    "motor": deepcopy(
                        self._active_motor
                    ),
                }

            inspection = self._active_motor[stage]

            inspection["complete"] = True
            inspection["detected"] = detected
            inspection["reference"] = reference
            inspection["result"] = result
            inspection["timestamp"] = self._now()

            front_complete = self._active_motor[
                "front"
            ]["complete"]

            end_complete = self._active_motor[
                "end"
            ]["complete"]

            if front_complete and end_complete:
                front_result = self._active_motor[
                    "front"
                ]["result"]

                end_result = self._active_motor[
                    "end"
                ]["result"]

                self._active_motor["overall_result"] = (
                    "PASS"
                    if (
                        front_result == "PASS"
                        and end_result == "PASS"
                    )
                    else "FAIL"
                )

                self._active_motor["status"] = "COMPLETED"
                self._active_motor[
                    "completed_at"
                ] = self._now()

            elif front_complete:
                self._active_motor[
                    "status"
                ] = "WAITING_FOR_END"

            return {
                "ok": True,
                "message": (
                    f"{stage.title()} inspection recorded."
                ),
                "motor": deepcopy(
                    self._active_motor
                ),
            } 
    def close_completed_motor(self):
        with self._lock:
            if self._active_motor is None:
                return {
                    "ok": False,
                    "message": "No active motor.",
                    "motor": None,
                }

            if self._active_motor["status"] != "COMPLETED":
                return {
                    "ok": False,
                    "message": (
                        "The active motor inspection "
                        "is not complete."
                    ),
                    "motor": deepcopy(
                        self._active_motor
                    ),
                }

            completed_motor = deepcopy(
                self._active_motor
            )

            barcode = completed_motor["barcode"]
            self._active_motor = None

            return {
                "ok": True,
                "message": (
                    f"Motor {barcode} completed "
                    "and closed."
                ),
                "motor": completed_motor,
            }    
    def cancel_motor(self):
        with self._lock:
            if self._active_motor is None:
                return {
                    "ok": False,
                    "message": "No active motor to cancel.",
                    "motor": None,
                }

            barcode = self._active_motor["barcode"]
            self._active_motor = None

            return {
                "ok": True,
                "message": (
                    f"Motor {barcode} was cancelled."
                ),
                "motor": None,
            }