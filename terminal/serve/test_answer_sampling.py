"""CPU-only: an answer under way goes on with its own sampling, the thought keeps the request's: python -m unittest serve.test_answer_sampling."""
import contextlib
import io
import threading
import unittest
from serve.server import MockEngine, Service
from serve.test_reasoning_loop_recovery import RecordingEngine, Tokenizer

ANSWER = "The harbour was empty and the lamps were out. " * 6
STRICT = {"top_p": 0.8, "presence_penalty": 0.0}


class AnswerSampling(unittest.TestCase):
    def run_once(self, said, rest="And so on.", after=STRICT, thinking=True, **asked):
        tok = Tokenizer()
        ids = tok.encode("<|im_start|>user\nTask<|im_end|>\n<|im_start|>assistant\n<think>\n", parse_special=True)
        engine = RecordingEngine(tok, [said, rest])
        service = Service(engine, tok, None)
        service.answer_room, service.answer_sampling = False, after
        with contextlib.redirect_stdout(io.StringIO()):
            events = list(service.run(ids, thinking, [], 40000, {"presence_penalty": 1.5, "top_p": 0.95, **asked}, threading.Event()))
        return tok, engine, "".join(e.text for kind, e in events if kind == "event" and e.kind == "content"), events[-1][1]

    def test_the_answer_goes_on_from_its_own_words_under_the_strict_settings(self):
        tok, engine, said, done = self.run_once("I think." + "</think>\n\n" + ANSWER)
        self.assertEqual(len(engine.calls), 2)
        self.assertEqual(done["finish"], "stop")
        kept = tok.decode(engine.calls[1][0])
        self.assertIn("I think.", kept)
        self.assertTrue(ANSWER.startswith(said.removesuffix("And so on.").lstrip()) and len(said) > 70)

    def test_a_thought_however_long_and_the_line_before_a_call_are_left_alone(self):
        self.assertEqual(len(self.run_once("I think again. " * 200 + "</think>\n\nI open the file.")[1].calls), 1)

    def test_off_without_the_setting_and_for_a_turn_without_a_thought(self):
        self.assertEqual(Service(MockEngine(Tokenizer(), ["x"]), Tokenizer(), None).answer_sampling, {})
        self.assertEqual(len(self.run_once("I think.</think>\n\n" + ANSWER, after={})[1].calls), 1)

    def test_a_request_may_name_its_own(self):
        self.assertEqual(len(self.run_once("I think.</think>\n\n" + ANSWER, after={}, answer_sampling=STRICT)[1].calls), 2)
        self.assertEqual(len(self.run_once("I think.</think>\n\n" + ANSWER, answer_sampling={})[1].calls), 1)


if __name__ == "__main__":
    unittest.main()
