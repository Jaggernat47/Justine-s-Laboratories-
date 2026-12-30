from flask import Flask, jsonify, request
import math

app = Flask(__name__)


@app.post("/calculate")
def calculate():
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return jsonify({"error": "Request body must be a JSON object."}), 400

    num1 = data.get("num1")
    num2 = data.get("num2")
    operation = data.get("operation")

    if (
        isinstance(num1, bool)
        or isinstance(num2, bool)
        or not isinstance(num1, (int, float))
        or not isinstance(num2, (int, float))
    ):
        return jsonify({"error": "Both num1 and num2 must be numbers."}), 400

    if not math.isfinite(num1) or not math.isfinite(num2):
        return jsonify({"error": "Numbers must be finite."}), 400

    if operation == "add":
        result = num1 + num2
    elif operation == "subtract":
        result = num1 - num2
    elif operation == "multiply":
        result = num1 * num2
    elif operation == "divide":
        if num2 == 0:
            return jsonify({"error": "Cannot divide by zero."}), 400
        result = num1 / num2
    else:
        return jsonify({"error": "Operation must be add, subtract, multiply, or divide."}), 400

    if not math.isfinite(result):
        return jsonify({"error": "The calculation result is not finite."}), 400

    return jsonify({
        "num1": num1,
        "num2": num2,
        "operation": operation,
        "result": result,
    })


@app.get("/ping")
def ping():
    return jsonify({"status": "Python starter is running"})


if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5001, debug=True)
