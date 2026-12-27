"""CPU-only: a thought that only repeats itself is closed there: python -m unittest serve.test_reasoning_loop_close."""
import contextlib
import io
import threading
import unittest
from serve.server import HIGH_EFFORT, REASONING_WRAP_UP, MockEngine, Service
from serve.test_reasoning_loop_recovery import RecordingEngine, Tokenizer

DECIDED = "I will run the tests. If one fails I will read the error, then correct the code and run them again. "


class ReasoningLoopClose(unittest.TestCase):
    def setUp(self):
        self.tok = Tokenizer()
        self.ids = self.tok.encode('<|im_start|>system\n' + HIGH_EFFORT + '<|im_end|>\n<|im_start|>user\nTask<|im_end|>\n'
                                   '<|im_start|>assistant\n<think>\n', parse_special=True)

    def run_once(self, thought, close, after='The answer.', recovery=False):
        engine = RecordingEngine(self.tok, [thought, after])
        service = Service(engine, self.tok, None)
        service.answer_room = False
        service.reasoning_loop_close, service.reasoning_loop_recovery = close, recovery
        out = io.StringIO()
        with contextlib.redirect_stdout(out):
            events = list(service.run(self.ids, True, [], 40000, {}, threading.Event()))
        said = "".join(e.text for kind, e in events if kind == "event" and e.kind == "content")
        return engine, events[-1][1], said, out.getvalue()

    def test_a_thought_that_goes_round_is_closed_and_the_model_answers(self):
        engine, done, said, log = self.run_once(DECIDED * 300, True)
        self.assertEqual(len(engine.calls), 2)
        self.assertIn(REASONING_WRAP_UP.strip().split("\n")[0], self.tok.decode(engine.calls[1][0]))
        self.assertIn("The answer.", said)
        self.assertEqual(done["finish"], "stop")
        self.assertLess(done["completion_tokens"], 6000)        # the loop alone is 30,000
        self.assertIn("closing the thinking (reasoning_loop_close)", log)

    def test_it_is_closed_before_the_effort_swap_is_tried(self):
        engine, done, said, _log = self.run_once(DECIDED * 300, True, recovery=True)
        self.assertEqual((len(engine.calls), done["reasoning_recoveries"]), (2, 0))
        self.assertIn("The answer.", said)

    def test_a_long_thought_that_moves_on_is_left_alone(self):
        steps = "".join(f"Step {i}: the rule {i * 7} applies to the row {i * 13} and gives {i * 91}. " for i in range(400))
        engine, done, said, log = self.run_once(steps + "</think>\nDone.", True)
        self.assertEqual(len(engine.calls), 1)
        self.assertIn("Done.", said)
        self.assertNotIn("reasoning_loop_close", log)

    def test_code_drafted_twice_is_not_a_loop(self):
        draft = "".join(f"def rule_{i}(row): return row[{i}] + {i * 3}\n" for i in range(60))
        engine, _done, said, _log = self.run_once(
            f"First draft.\n{draft}It misses a case, so again.\n{draft}Good.</think>\nDone.", True)
        self.assertEqual(len(engine.calls), 1)
        self.assertIn("Done.", said)

    def test_off_by_default(self):
        self.assertFalse(Service(MockEngine(self.tok, ['x']), self.tok, None).reasoning_loop_close)
        engine, _done, _said, _log = self.run_once(DECIDED * 60, False)
        self.assertEqual(len(engine.calls), 1)


if __name__ == "__main__":
    unittest.main()
