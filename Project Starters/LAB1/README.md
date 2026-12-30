# LAB1 Starter

This is a blank, independently implementable starter with a redesigned interface. Calculation behavior, gateway routes, and service integration are intentionally left for you to implement from the LAB1 handout.

## Start the Node gateway

1. Install Node.js and Python.
2. In this folder, run `npm install`.
3. Start the gateway with `npm start`.
4. Open `http://localhost:3000`.

## Start the Python service

In a second terminal, install the Python dependency with `python -m pip install -r requirements.txt`, then run `python app.py`.

The page is only a UI scaffold, and the `/calculate` route returns HTTP 501 until you implement it. Add your own validation, gateway communication, result display, and tests. Record only results you observed in `../../Word Templates/LAB1-Activity-Template.docx`.
