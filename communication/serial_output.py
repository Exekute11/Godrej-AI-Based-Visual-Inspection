import threading
import time

import serial


class SerialOutput:
    """
    Sends four camera results as four raw binary bytes.

    Byte order:
        Camera 1, Camera 2, Camera 3, Camera 4

    Values:
        0x01 = PASS
        0x00 = FAIL
    """

    def __init__(
        self,
        port="COM3",
        baudrate=9600,
        data_bits=8,
        parity="N",
        stop_bits=1,
        heartbeat_seconds=1.0,
    ):
        self.port = port
        self.baudrate = baudrate
        self.data_bits = data_bits
        self.parity = parity
        self.stop_bits = stop_bits
        self.heartbeat_seconds = heartbeat_seconds

        self._serial = None
        self._thread = None
        self._stop_event = threading.Event()
        self._lock = threading.Lock()

        self._latest_outputs = ("X", "X", "X", "X")
        self._last_sent_outputs = None

    def start(self):
        if self._thread and self._thread.is_alive():
            return

        self._stop_event.clear()

        self._thread = threading.Thread(
            target=self._run,
            name="SerialOutput",
            daemon=True,
        )
        self._thread.start()

    def update_outputs(
        self,
        camera_1,
        camera_2,
        camera_3,
        camera_4,
    ):
        values = (
            camera_1,
            camera_2,
            camera_3,
            camera_4,
        )

        if any(value not in (0, 1, "X") for value in values):
            raise ValueError(
                "Channel output must be 0, 1, or X."
            )

        with self._lock:
            self._latest_outputs = values

    def _get_latest_outputs(self):
        with self._lock:
            return self._latest_outputs

    def _open_port(self):
        self._serial = serial.Serial(
            port=self.port,
            baudrate=self.baudrate,
            bytesize=self.data_bits,
            parity=self.parity,
            stopbits=self.stop_bits,
            timeout=1,
            write_timeout=1,
            xonxoff=False,
            rtscts=False,
            dsrdtr=False,
        )

        self._last_sent_outputs = None

        print(
            f"[SERIAL] Opened {self.port} | "
            f"{self.baudrate},"
            f"{self.data_bits},"
            f"{self.parity},"
            f"{self.stop_bits}"
        )

    def _run(self):
        last_send_time = 0.0

        while not self._stop_event.is_set():
            try:
                if self._serial is None or not self._serial.is_open:
                    self._open_port()

                outputs = self._get_latest_outputs()
                current_time = time.monotonic()

                output_changed = (
                    outputs != self._last_sent_outputs
                )

                heartbeat_due = (
                    current_time - last_send_time
                    >= self.heartbeat_seconds
                )

                if output_changed or heartbeat_due:
                    message = (
                        f"~D1={outputs[0]},"
                        f"D2={outputs[1]},"
                        f"D3={outputs[2]},"
                        f"D4={outputs[3]}#\r\n"
                    )

                    packet = message.encode("ascii")

                    self._serial.write(packet)
                    self._serial.flush()

                    print(
                        f"[SERIAL] Sent: {message.strip()}"
                    )

                    self._last_sent_outputs = outputs
                    last_send_time = current_time

                time.sleep(0.1)

            except (
                serial.SerialException,
                serial.SerialTimeoutException,
                OSError,
            ) as error:
                if not self._stop_event.is_set():
                    print(f"[SERIAL] Port error: {error}")
                    print("[SERIAL] Retrying in 2 seconds...")

                self._close_port()
                time.sleep(2)

    def stop(self):
        self._stop_event.set()
        self._close_port()

        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=3)

        print("[SERIAL] Output stopped.")

    def _close_port(self):
        if self._serial is not None:
            try:
                if self._serial.is_open:
                    self._serial.close()
            except (serial.SerialException, OSError):
                pass

            self._serial = None