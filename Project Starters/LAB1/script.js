const form = document.querySelector('#calculator-form');
const num1Input = document.querySelector('#number-one');
const operationInput = document.querySelector('#operation');
const num2Input = document.querySelector('#number-two');
const submitButton = form.querySelector('button');
const statusLabel = document.querySelector('.status');
const resultValue = document.querySelector('#result-value');

function setStatus(message, connected) {
  statusLabel.textContent = message;
  statusLabel.style.background = connected ? '#e5f1ed' : '#f8ede7';
  statusLabel.style.color = connected ? '#287c72' : '#b65f4f';
}

async function checkBackend() {
  try {
    const response = await fetch('/api/ping');
    if (!response.ok) throw new Error('Backend unavailable');
    setStatus('Backend connected', true);
  } catch (error) {
    setStatus('Backend not connected', false);
  }
}

function formatNumber(value) {
  return Number.isInteger(value)
    ? String(value)
    : Number(value.toPrecision(12)).toString();
}

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  submitButton.disabled = true;
  resultValue.textContent = 'Calculating...';

  const num1 = num1Input.value === '' ? null : Number(num1Input.value);
  const num2 = num2Input.value === '' ? null : Number(num2Input.value);

  if (num1 === null || num2 === null || !operationInput.value) {
    resultValue.textContent = 'Enter both numbers and choose an operation.';
    submitButton.disabled = false;
    return;
  }

  if (!Number.isFinite(num1) || !Number.isFinite(num2)) {
    resultValue.textContent = 'Please enter valid finite numbers.';
    submitButton.disabled = false;
    return;
  }

  try {
    const response = await fetch('/api/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        num1,
        num2,
        operation: operationInput.value,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      throw new Error(data.error || 'Calculation failed.');
    }

    resultValue.textContent = formatNumber(data.result);
  } catch (error) {
    resultValue.textContent = error.message;
  } finally {
    submitButton.disabled = false;
  }
});

function updateSubmitButton() {
  submitButton.disabled =
    num1Input.value === '' ||
    num2Input.value === '' ||
    operationInput.value === '';
}

for (const input of [num1Input, num2Input, operationInput]) {
  input.addEventListener('input', updateSubmitButton);
  input.addEventListener('change', updateSubmitButton);
}

submitButton.type = 'submit';
updateSubmitButton();
checkBackend();
