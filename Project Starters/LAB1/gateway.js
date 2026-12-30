const express = require('express');
const path = require('path');

const app = express();
const port = 3000;
const pythonServiceUrl = 'http://127.0.0.1:5001';

app.use(express.json());
app.use(express.static(__dirname));

app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

async function proxyCalculation(req, res) {
  try {
    const response = await fetch(`${pythonServiceUrl}/calculate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(req.body),
    });

    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    return res.status(502).json({
      error: 'Python calculation service is unavailable.',
    });
  }
}

app.post(['/api/calculate', '/calculate'], proxyCalculation);

app.get(['/api/ping', '/ping'], async (req, res) => {
  try {
    const response = await fetch(`${pythonServiceUrl}/ping`);
    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    return res.status(502).json({
      error: 'Python calculation service is unavailable.',
    });
  }
});

app.listen(port, () => {
  console.log(`LAB1 starter available at http://localhost:${port}`);
});
