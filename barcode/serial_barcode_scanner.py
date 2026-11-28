import threading
import time

import serial


class SerialBarcodeScanner:
    """
    Continuously reads barcode values from an RS-232 scanner.

    The scanner should terminate each barcode using:
    CR, LF, or CR+LF.
    """

    def __init__(
        self,
        barcode_callback,
        port="COM4",
        baudrate=9600,
        data_bits=8,
        parity="N",
        stop_bits=1,
        timeout=0.2,
    ):
        self.barcode_callback = barcode_callback

        self.port = port
        self.baudrate = baudrate
        self.data_bits = data_bits
        self.parity = parity
        self.stop_bits = stop_bits
        self.timeout = timeout

        self._serial = None
        self._thread = None
        self._stop_event = threading.Event()
        self._buffer = bytearray()

    def start(self):
        if self._thread and self._thread.is_alive():
            return

        self._stop_event.clear()

        self._thread = threading.Thread(
            target=self._run,
            name="SerialBarcodeScanner",
            daemon=True,
        )

        self._thread.start()

    def _open_port(self):
        self._serial = serial.Serial(
            port=self.port,
            baudrate=self.baudrate,
            bytesize=self.data_bits,
            parity=self.parity,
            stopbits=self.stop_bits,
            timeout=self.timeout,
            write_timeout=1,
            xonxoff=False,
            rtscts=False,
            dsrdtr=False,
        )

        print(
            f"[BARCODE] Scanner opened on {self.port} | "
            f"{self.baudrate},"
            f"{self.data_bits},"
            f"{self.parity},"
            f"{self.stop_bits}"
        )

    def _run(self):
        while not self._stop_event.is_set():
            try:
                if (
                    self._serial is None
                    or not self._serial.is_open
                ):
                    self._open_port()

                data = self._serial.read(
                    self._serial.in_waiting or 1
                )

                if data:
                    self._process_data(data)

            except (
                serial.SerialException,
                serial.SerialTimeoutException,
                OSError,
            ) as error:
                if not self._stop_event.is_set():
                    print(
                        f"[BARCODE] Scanner error: {error}"
                    )

                    print(
                        "[BARCODE] Retrying in 2 seconds..."
                    )

                self._close_port()
                time.sleep(2)

    def _process_data(self, data):
        for byte in data:
            if byte in (10, 13):
                if self._buffer:
                    self._process_barcode()
            else:
                self._buffer.append(byte)

                if len(self._buffer) > 200:
                    print(
                        "[BARCODE] Invalid barcode data "
                        "discarded."
                    )

                    self._buffer.clear()

    def _process_barcode(self):
        try:
            barcode = self._buffer.decode(
                "ascii",
                errors="strict",
            ).strip()

        except UnicodeDecodeError:
            print(
                "[BARCODE] Non-ASCII scanner data discarded."
            )

            self._buffer.clear()
            return

        self._buffer.clear()

        if not barcode:
            return

        print(f"[BARCODE] Scanned: {barcode}")

        try:
            self.barcode_callback(barcode)

        except Exception as error:
            print(
                f"[BARCODE] Processing error: {error}"
            )

    def stop(self):
        self._stop_event.set()
        self._close_port()

        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=3)

        print("[BARCODE] Scanner stopped.")

    def _close_port(self):
        if self._serial is not None:
            try:
                if self._serial.is_open:
                    self._serial.close()

            except (serial.SerialException, OSError):
                pass

            self._serial = None