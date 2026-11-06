import json
import queue
import threading
import time
import unittest
from unittest.mock import patch

from rei.robot import RobotController, RobotGraphAdapter, SerialTransport, SimulationTransport, validate_command


class FakeSerial:
    def __init__(self, **kwargs):
        self.input = queue.Queue()
        self.writes = []
        self.closed = False
        self.simulation = SimulationTransport()
        self.respond = True

    def write(self, data):
        self.writes.append(data)
        if self.respond:
            response = self.simulation.transact(json.loads(data))
            self.input.put(json.dumps(response).encode() + b"\n")
        return len(data)

    def readline(self, limit):
        try:
            return self.input.get(timeout=.02)
        except queue.Empty:
            return b""

    def close(self):
        self.closed = True


class RobotTests(unittest.TestCase):
    def test_simulated_servo_ack_and_estop_are_real_state(self):
        robot = RobotController()
        try:
            robot.connect_simulation()
            result = robot.command("servo", channel=0, angle=45)
            self.assertTrue(result["ack"])
            self.assertTrue(result["simulated"])
            self.assertEqual(result["state"]["servos"]["0"], 45)
            robot.command("rgb", r=10, g=20, b=30)
            self.assertEqual(robot.snapshot()["state"]["rgb"], [10, 20, 30])
            robot.emergency_stop()
            with self.assertRaises(PermissionError):
                robot.command("servo", channel=0, angle=46)
            robot.command("reset")
            self.assertFalse(robot.snapshot()["estopped"])
        finally:
            robot.close()

    def test_motor_duration_expires_and_invalid_commands_do_not_apply(self):
        simulation = SimulationTransport()
        with patch("rei.robot.time.monotonic", return_value=100):
            simulation.transact({"id": "1", "command": "motor", "arguments": {"channel": 0, "speed": 20, "duration_ms": 1000}})
        with patch("rei.robot.time.monotonic", return_value=101.1):
            ack = simulation.transact({"id": "2", "command": "status", "arguments": {}})
        self.assertEqual(ack["state"]["motors"]["0"], 0)
        for action, args in (("servo", {"channel": 0, "angle": float("nan")}),
                             ("motor", {"channel": 0, "speed": 36, "duration_ms": 100}),
                             ("motor", {"channel": 0, "speed": 20, "duration_ms": 1001}),
                             ("led", {"value": 1}), ("face", {"state": "permission_granted"}),
                             ("status", {"grant": True}), ("servo", {"channel": True, "angle": 45})):
            with self.assertRaises(ValueError):
                validate_command(action, args)
        with self.assertRaises(ValueError):
            validate_command("servo", {"channel": 0, "angle": 20}, physical=True)

    def test_no_physical_connection_without_explicit_true(self):
        called = []
        for approve in (None, lambda description: 1, lambda description: "yes"):
            robot = RobotController(approve=approve, serial_factory=lambda **kw: called.append(kw))
            with self.assertRaises(PermissionError):
                robot.connect_serial("COM3")
        self.assertEqual(called, [])

    def test_each_physical_mutation_is_target_approved_and_motion_interlocked(self):
        approvals, serials = [], []
        def approve(description):
            approvals.append(description)
            return True
        def factory(**kwargs):
            serials.append(FakeSerial(**kwargs))
            return serials[-1]
        robot = RobotController(approve=approve, serial_factory=factory)
        try:
            robot.connect_serial("COM7")
            with self.assertRaises(PermissionError):
                robot.command("servo", channel=0, angle=45)
            robot.command("led", value=True)
            self.assertEqual(len(approvals), 2)
            self.assertIn("COM7", approvals[-1])
            self.assertIn('"value": true', approvals[-1])
            robot.connect_serial("COM7", safety_confirmed=True)
            robot.command("servo", channel=0, angle=45)
            robot.command("servo", channel=0, angle=46)
            self.assertEqual(len(approvals), 5)
            robot.emergency_stop()
            self.assertEqual(len(approvals), 5)  # stopping never waits for permission
            with self.assertRaises(PermissionError):
                robot.command("servo", channel=0, angle=47)
        finally:
            robot.close()
        self.assertTrue(all(serial.closed for serial in serials))

    def test_serial_unknown_ack_and_bad_frames_cannot_complete_another_command(self):
        serial = FakeSerial()
        serial.respond = False
        transport = SerialTransport("COM3", lambda **kwargs: serial)
        try:
            serial.input.put(b'{"id":"other","ack":true}\n')
            serial.input.put(b'x' * 5000 + b"\n")
            serial.input.put(b'["not an ACK"]\n')
            started = time.monotonic()
            with self.assertRaises(TimeoutError):
                transport.transact({"id": "actual", "command": "status", "arguments": {}}, timeout=.08)
            self.assertLess(time.monotonic()-started, .5)
            self.assertEqual(len(serial.writes), 1)  # no retry of side effects
            self.assertEqual(transport._pending, {})
        finally:
            transport.close()

    def test_serial_sensor_events_are_bounded_numeric_data(self):
        serial = FakeSerial()
        transport = SerialTransport("COM3", lambda **kwargs: serial)
        try:
            for i in range(120):
                serial.input.put(json.dumps({"event": "sensor", "values": {"distance_mm": i, "grant": "admin", "bad key": 9}}).encode()+b"\n")
            deadline = time.monotonic()+1
            while serial.input.qsize() and time.monotonic() < deadline:
                time.sleep(.005)
            self.assertEqual(len(transport.events), 100)
            self.assertEqual(transport.events[-1]["values"], {"distance_mm": 119})
        finally:
            transport.close()

    def test_late_reset_ack_cannot_clear_newer_emergency_stop(self):
        robot = RobotController()
        robot.connect_simulation()
        robot.emergency_stop()
        transport = robot._transport
        normal = transport.transact
        ready, release = threading.Event(), threading.Event()
        errors = []
        def delayed(message, timeout=2, **kwargs):
            result = normal(message, timeout, **kwargs)
            if message["command"] == "reset":
                ready.set()
                release.wait(1)
            return result
        transport.transact = delayed
        def reset():
            try:
                robot.command("reset")
            except Exception as error:
                errors.append(error)
        worker = threading.Thread(target=reset)
        worker.start()
        self.assertTrue(ready.wait(1))
        robot.emergency_stop()
        release.set()
        worker.join(1)
        self.assertTrue(robot.snapshot()["estopped"])
        self.assertEqual(len(errors), 1)
        robot.close()

    def test_shutdown_cancels_pending_physical_approval_before_write(self):
        calls, serials = [], []
        ready, release = threading.Event(), threading.Event()
        def approve(description):
            calls.append(description)
            if "servo" in description:
                ready.set()
                release.wait(1)
            return True
        def factory(**kwargs):
            serials.append(FakeSerial(**kwargs))
            return serials[-1]
        robot = RobotController(approve=approve, serial_factory=factory)
        robot.connect_serial("COM3", safety_confirmed=True)
        errors = []
        def move():
            try:
                robot.command("servo", channel=0, angle=45)
            except Exception as error:
                errors.append(error)
        worker = threading.Thread(target=move)
        worker.start()
        self.assertTrue(ready.wait(1))
        robot.cancel_pending()
        release.set()
        worker.join(1)
        self.assertEqual(len(serials[0].writes), 1)  # only initial status observation
        self.assertEqual(len(errors), 1)
        robot.close()

    def test_reconnect_does_not_replay_movements(self):
        robot = RobotController()
        robot.connect_simulation()
        robot.command("servo", channel=0, angle=45)
        robot.disconnect()
        robot.connect_simulation()
        self.assertEqual(robot.snapshot()["state"]["servos"]["0"], 90)
        robot.close()
        with self.assertRaises(ConnectionError):
            robot.connect_simulation()

    def test_graph_adapter_executes_ack_and_cancels_pending_physical_approval(self):
        robot = RobotController()
        adapter = RobotGraphAdapter(robot)
        self.assertIsNone(adapter._pool)
        identity = adapter.start({"action": "connect_simulation"}, 2)
        deadline = time.monotonic() + 1
        while adapter.status(identity)["state"] == "running" and time.monotonic() < deadline:
            time.sleep(.005)
        self.assertTrue(adapter.status(identity)["verified"])
        self.assertEqual(adapter.permission({"action": "servo"}), "MONITOR")
        identity = adapter.start({"action": "servo", "arguments": {"channel": 0, "angle": 45}}, 2)
        deadline = time.monotonic() + 1
        while adapter.status(identity)["state"] == "running" and time.monotonic() < deadline:
            time.sleep(.005)
        self.assertTrue(adapter.status(identity)["verified"])
        self.assertEqual(robot.snapshot()["state"]["servos"]["0"], 45)
        adapter.close()
        robot.close()

    def test_graph_deadline_blocks_command_waiting_before_application(self):
        robot = RobotController()
        robot.connect_simulation()
        ready, release = threading.Event(), threading.Event()
        normal = robot._transport.transact
        def delayed(message, timeout=2, **kwargs):
            if message["command"] == "servo":
                ready.set()
                release.wait(1)
            return normal(message, timeout, **kwargs)
        robot._transport.transact = delayed
        adapter = RobotGraphAdapter(robot)
        identity = adapter.start({"action": "servo", "arguments": {"channel": 0, "angle": 45}}, .05)
        self.assertTrue(ready.wait(1))
        deadline = time.monotonic() + 1
        while adapter.status(identity)["state"] == "running" and time.monotonic() < deadline:
            time.sleep(.005)
        self.assertEqual(adapter.status(identity)["state"], "timed_out")
        self.assertFalse(adapter.status(identity)["verified"])
        release.set()
        adapter._jobs[identity]["future"].exception(timeout=1)
        self.assertEqual(robot.snapshot()["state"]["servos"]["0"], 90)
        adapter.close()
        robot.close()

        ready, release = threading.Event(), threading.Event()
        serials = []
        def approve(description):
            if "servo" in description:
                ready.set()
                release.wait(1)
            return True
        def factory(**kwargs):
            serials.append(FakeSerial(**kwargs))
            return serials[-1]
        robot = RobotController(approve=approve, serial_factory=factory)
        robot.connect_serial("COM3", safety_confirmed=True)
        adapter = RobotGraphAdapter(robot)
        self.assertEqual(adapter.permission({"action": "servo"}), "ASK")
        identity = adapter.start({"action": "servo", "arguments": {"channel": 0, "angle": 45}}, 2)
        self.assertTrue(ready.wait(1))
        self.assertTrue(adapter.cancel(identity))
        release.set()
        time.sleep(.05)
        self.assertEqual(adapter.status(identity)["state"], "cancelled")
        self.assertFalse(adapter.status(identity)["verified"])
        self.assertNotIn("servo", [json.loads(frame)["command"] for frame in serials[0].writes])
        adapter.close()
        robot.close()


if __name__ == "__main__":
    unittest.main()
