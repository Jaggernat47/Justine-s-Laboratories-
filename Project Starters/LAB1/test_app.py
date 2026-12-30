import unittest

from app import app


class CalculatorRouteTests(unittest.TestCase):
    def setUp(self):
        self.client = app.test_client()

    def test_all_operations(self):
        cases = [
            ("add", 4, 3, 7),
            ("subtract", 4, 3, 1),
            ("multiply", 4, 3, 12),
            ("divide", 8, 2, 4),
        ]
        for operation, num1, num2, expected in cases:
            with self.subTest(operation=operation):
                response = self.client.post(
                    "/calculate",
                    json={"num1": num1, "num2": num2, "operation": operation},
                )
                self.assertEqual(response.status_code, 200)
                self.assertEqual(response.get_json()["result"], expected)

    def test_divide_by_zero(self):
        response = self.client.post(
            "/calculate",
            json={"num1": 10, "num2": 0, "operation": "divide"},
        )
        self.assertEqual(response.status_code, 400)
        self.assertIn("zero", response.get_json()["error"])

    def test_invalid_input(self):
        response = self.client.post(
            "/calculate",
            json={"num1": "not-a-number", "num2": 2, "operation": "add"},
        )
        self.assertEqual(response.status_code, 400)


if __name__ == "__main__":
    unittest.main()
