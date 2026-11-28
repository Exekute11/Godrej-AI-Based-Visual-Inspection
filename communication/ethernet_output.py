import socket
import threading
import time


class EthernetOutputServer:
    """
    Publishes four camera results as ASCII text over Ethernet.

    Example message:
        1,0,1,1

    Position mapping:
        Camera 1, Camera 2, Camera 3, Camera 4
    """

    def __init__(
    self,
    host="0.0.0.0",
    port=5001,
    output_format="raw_binary",
    ):
        self.host = host
        self.port = port
        self.output_format = output_format

        self._server_socket = None
        self._client_socket = None
        self._thread = None
        self._stop_event = threading.Event()
        self._lock = threading.Lock()

        self._latest_outputs = (0, 0, 0, 0)
        self._last_sent_message = None

    def start(self):
        if self._thread and self._thread.is_alive():
            return

        self._stop_event.clear()

        self._thread = threading.Thread(
            target=self._run,
            name="EthernetOutputServer",
            daemon=True,
        )
        self._thread.start()

    def update_outputs(self, camera_1, camera_2, camera_3, camera_4):
        values = [camera_1, camera_2, camera_3, camera_4]

        if any(value not in (0, 1) for value in values):
            raise ValueError("Camera outputs must contain only 0 or 1.")

        with self._lock:
            self._latest_outputs = tuple(values)

    def _get_latest_message(self):
        with self._lock:
            outputs = self._latest_outputs

        if self.output_format == "raw_binary":
            return bytes(outputs)

        return (
            ",".join(str(value) for value in outputs) + "\n"
        ).encode("ascii")


    def _run(self):
        while not self._stop_event.is_set():
            try:
                self._create_server()
                self._wait_for_client()
                self._send_loop()

            except OSError as error:
                if not self._stop_event.is_set():
                    print(f"[ETHERNET] Connection error: {error}")
                    time.sleep(1)

            finally:
                self._close_client()
                self._close_server()

    def _create_server(self):
        self._server_socket = socket.socket(
            socket.AF_INET,
            socket.SOCK_STREAM,
        )

        self._server_socket.setsockopt(
            socket.SOL_SOCKET,
            socket.SO_REUSEADDR,
            1,
        )

        self._server_socket.bind((self.host, self.port))
        self._server_socket.listen(1)
        self._server_socket.settimeout(1.0)

        print(
            f"[ETHERNET] Output server listening on "
            f"{self.host}:{self.port}"
        )

    def _wait_for_client(self):
        while not self._stop_event.is_set():
            try:
                client_socket, client_address = (
                    self._server_socket.accept()
                )

                client_socket.settimeout(1.0)
                self._client_socket = client_socket
                self._last_sent_message = None

                print(
                    f"[ETHERNET] Receiver connected: "
                    f"{client_address[0]}:{client_address[1]}"
                )
                return

            except socket.timeout:
                continue

    def _send_loop(self):
        last_send_time = 0.0
        heartbeat_interval = 1.0

        while (
            not self._stop_event.is_set()
            and self._client_socket is not None
        ):
            message = self._get_latest_message()
            current_time = time.monotonic()

            output_changed = message != self._last_sent_message
            heartbeat_due = (
                current_time - last_send_time
                >= heartbeat_interval
            )

            if output_changed or heartbeat_due:
                self._client_socket.sendall(message)

                if output_changed:
                    if self.output_format == "raw_binary":
                        shown = list(message)
                    else:
                        shown = message.decode("ascii").strip()

                    print(f"[ETHERNET] Sent: {shown}")

                self._last_sent_message = message
                last_send_time = current_time

            time.sleep(0.1)

    def stop(self):
        self._stop_event.set()
        self._close_client()
        self._close_server()

        if self._thread and self._thread.is_alive():
            self._thread.join(timeout=2)

        print("[ETHERNET] Output server stopped.")

    def _close_client(self):
        if self._client_socket is not None:
            try:
                self._client_socket.close()
            except OSError:
                pass

            self._client_socket = None

    def _close_server(self):
        if self._server_socket is not None:
            try:
                self._server_socket.close()
            except OSError:
                pass

            self._server_socket = None